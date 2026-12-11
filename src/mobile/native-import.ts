import { toJSONAsync, fromCrossJSON } from "seroval";
import { supabase } from "../integrations/supabase/client";
import { extractSoundCloudUrl, extractTikTokUrl } from "../lib/tiktok-url";
import { resolveTikTok } from "../lib/tiktok-resolve";

async function hosted<T>(file: string, name: string, payload: unknown) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in to save music.");
  // Use the same production function ID and transport as the hosted import form.
  const key = "src/lib/" + file + ".functions.ts--" + name + "_createServerFn_handler";
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  );
  const id = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const init = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-tsr-serverFn": "true",
      Authorization: "Bearer " + data.session.access_token,
    },
    body: JSON.stringify(await toJSONAsync({ data: payload })),
  };
  // Import is idempotent for an account and provider ID. Retry a temporary
  // transport failure once, never a policy error or a playlist membership write.
  const send = () =>
    fetch("https://tiksong.lovable.app/_serverFn/" + id, {
      ...init,
      signal: AbortSignal.timeout(45000),
    });
  let response = await send().catch((error) => {
    if (file !== "soundcloud" || !navigator.onLine) throw error;
    return null;
  });
  if (file === "soundcloud" && (!response || [408, 502, 503, 504].includes(response.status))) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    response = await send();
  }
  if (!response) throw new Error("Couldn’t reach the music service.");
  if (response.status === 429) throw new Error("Too many imports. Wait a moment and try again.");
  if (response.status === 401) throw new Error("Sign in again to save music.");
  const body = await response.json().catch(() => null);
  if (!body || (!response.ok && !response.headers.has("x-tss-serialized")))
    throw new Error("Couldn’t import this audio. Try again.");
  const packet = fromCrossJSON(body, { refs: new Map() }) as {
    error?: Error;
    result?: T;
  };
  if (packet?.error) throw packet.error;
  if (!response.ok || !packet?.result) throw new Error("The request did not finish. Try again.");
  return packet.result;
}

export type ImportPreview = {
  title: string;
  artist: string | null;
  coverUrl?: string | null | undefined;
  duration?: number | null | undefined;
};
export async function previewLink(input: string): Promise<ImportPreview> {
  const sc = extractSoundCloudUrl(input),
    tt = extractTikTokUrl(input);
  if (sc) return hosted<ImportPreview>("soundcloud", "previewSoundCloud", { url: sc });
  if (tt) return resolveTikTok(tt);
  throw new Error("Paste a Spotify or SoundCloud track, or a TikTok link.");
}
export async function importLink(input: string, quality: "high" | "standard" = "high") {
  const sc = extractSoundCloudUrl(input),
    tt = extractTikTokUrl(input);
  if (!sc && !tt) throw new Error("Enter a TikTok or SoundCloud link.");
  const result = await hosted<{ id: string; duplicate: boolean }>(
    sc ? "soundcloud" : "tiktok",
    sc ? "importSoundCloud" : "importTikTok",
    sc ? { url: sc } : await resolveTikTok(tt!, quality),
  );
  if (!result.id) throw new Error("The import did not finish. Try again.");
  return result;
}
