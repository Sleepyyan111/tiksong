import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "../integrations/supabase/types";
import { importTrack, previewTrack, publicTrack } from "./soundcloud-import.server";

const limit = 4096;
const input = z
  .object({
    action: z.enum(["preview", "import"]),
    url: z
      .string()
      .max(2000)
      .refine(
        (value) => publicTrack.test(value) || /^https:\/\/on\.soundcloud\.com\/[\w-]+$/.test(value),
      ),
  })
  .strict();

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", ...(status === 405 ? { Allow: "POST" } : {}) },
  });
const fail = (status: number, code: string, message: string) => json({ code, message }, status);
const unavailable = () =>
  fail(503, "service_unavailable", "Couldn’t complete the import. Try again shortly.");
const unauthorized = () => fail(401, "unauthorized", "Sign in again to import music.");
const busy = () => fail(429, "rate_limited", "Too many requests. Wait a moment and try again.");

async function readInput(request: Request) {
  const tooLarge = () => fail(413, "invalid_request", "The request is too large.");
  const invalid = () =>
    fail(400, "invalid_request", "Choose an action and a public SoundCloud track link.");
  if (Number(request.headers.get("content-length")) > limit) return tooLarge();
  if (!request.body) return invalid();
  const reader = request.body.getReader();
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "",
      bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    const result = input.safeParse(JSON.parse(text + decoder.decode()));
    return result.success ? result.data : invalid();
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

// Native clients do not have a browser Origin. Never authenticate from cookies
// and never allow a cross-site browser request to bypass the hosted form.
export async function soundCloudRequest(request: Request) {
  if (request.method !== "POST") return fail(405, "invalid_request", "Use POST.");
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (
    (origin !== null && origin !== new URL(request.url).origin) ||
    (site !== null && site !== "same-origin" && site !== "none")
  )
    return fail(403, "forbidden", "This origin is not allowed.");
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s,]{1,8192})$/i)?.[1];
  if (!token) return unauthorized();
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return fail(415, "invalid_request", "Send a JSON request.");
  const body = await readInput(request);
  if (body instanceof Response) return body;

  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key || key.startsWith("sb_secret_")) return unavailable();
  try {
    const supabase = createClient<Database>(url, key, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: auth, error } = await supabase.auth.getUser(token);
    if (error?.status === 429) return busy();
    if (error && (!error.status || error.status >= 500)) return unavailable();
    if (error || !auth.user?.id) return unauthorized();
    const userId = auth.user.id;
    const ban = await supabase.rpc("is_banned", { _user_id: userId });
    if (ban.error || typeof ban.data !== "boolean") return unavailable();
    if (ban.data) return fail(403, "forbidden", "Importing is unavailable for this account.");

    const listener = { supabase, userId };
    if (body.action === "import") return json(await importTrack(listener, body.url));
    const { title, artist, creator, coverUrl, duration, sourceUrl, alreadyImported } =
      await previewTrack(listener, body.url);
    return json({ title, artist, creator, coverUrl, duration, sourceUrl, alreadyImported });
  } catch (error) {
    // Never return raw provider responses, storage paths, credentials or stack traces.
    const message = error instanceof Error ? error.message : "";
    if (/SoundCloud returned 429|Audio download failed \(429\)/i.test(message)) return busy();
    if (
      /Only a preview|can't be downloaded|couldn't be found|didn't provide audio|Audio download failed \((403|404|410|451)\)/i.test(
        message,
      )
    )
      return fail(422, "restricted", "Full audio is unavailable for this upload.");
    if (/Paste a link to a single SoundCloud track/i.test(message))
      return fail(400, "invalid_request", "Choose a single public SoundCloud track.");
    if (/Audio file is too large/i.test(message))
      return fail(422, "too_large", "This track is too large to import.");
    return unavailable();
  }
}
