import { toJSONAsync, fromCrossJSON } from "seroval";
import { supabase } from "../integrations/supabase/client";
import { extractSoundCloudUrl, extractTikTokUrl } from "../lib/tiktok-url";
import { resolveTikTok } from "../lib/tiktok-resolve";

export async function importLink(input: string) {
  const sc = extractSoundCloudUrl(input),
    tt = extractTikTokUrl(input);
  if (!sc && !tt) throw new Error("Enter a TikTok or SoundCloud link.");
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in to save music.");
  const file = sc ? "soundcloud" : "tiktok";
  const name = sc ? "importSoundCloud" : "importTikTok";
  // Use the same production function ID and transport as the hosted import form.
  const key = "src/lib/" + file + ".functions.ts--" + name + "_createServerFn_handler";
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  );
  const id = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const payload = sc ? { url: sc } : await resolveTikTok(tt!);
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
  const result = fromCrossJSON(await response.json(), { refs: new Map() }) as {
    error?: Error;
    result?: { id: string; duplicate: boolean };
  };
  if (result?.error) throw result.error;
  if (!result?.result?.id) throw new Error("The import did not finish. Try again.");
  return result.result.duplicate ? "Already in Saved" : "Added to Saved";
}
