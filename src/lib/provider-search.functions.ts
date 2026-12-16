import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { extractSpotifyUrl } from "./tiktok-url";
import { cloudResults, spotifyTitle } from "./provider-search.server";

export const searchSoundCloud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.string().trim().min(2).max(120).parse(input))
  .handler(({ data }) => cloudResults(data));

export const readSpotifyTitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const url = extractSpotifyUrl(z.string().max(2000).parse(input));
    if (!url) throw new Error("Paste a Spotify track link.");
    return url;
  })
  .handler(({ data }) => spotifyTitle(data));
