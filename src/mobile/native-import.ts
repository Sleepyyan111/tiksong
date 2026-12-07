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
  const response = await fetch("https://tiksong.lovable.app/_serverFn/" + id, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-tsr-serverFn": "true",
      Authorization: "Bearer " + data.session.access_token,
    },
    body: JSON.stringify(await toJSONAsync({ data: payload })),
  });
  if (!response.ok) throw new Error("Could not import that sound. Try again.");
  const packet = fromCrossJSON(await response.json(), { refs: new Map() }) as {
    error?: Error;
    result?: T;
  };
  if (packet?.error) throw packet.error;
  if (!packet?.result) throw new Error("The request did not finish. Try again.");
  return packet.result;
}

export type ImportPreview = {
  title: string;
  artist: string | null;
  coverUrl?: string | null;
  duration?: number | null;
};
export async function previewLink(input: string): Promise<ImportPreview> {
  const sc = extractSoundCloudUrl(input),
    tt = extractTikTokUrl(input);
  if (sc) return hosted<ImportPreview>("soundcloud", "previewSoundCloud", { url: sc });
  if (tt) return resolveTikTok(tt);
  throw new Error("Enter a TikTok or SoundCloud link.");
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
  return result.duplicate ? "Already in Saved" : "Added to Saved";
}
