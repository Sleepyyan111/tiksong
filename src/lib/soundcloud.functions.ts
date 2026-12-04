import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { downloadSoundCloud, resolveSoundCloud } from "./soundcloud.server";

const input = z.object({ url: z.string().url().max(2000).refine((u) => /^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\//i.test(u), "Not a SoundCloud link") });

export const previewSoundCloud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    const r = await resolveSoundCloud(data.url);
    const { data: existing } = await context.supabase.from("tracks").select("id, removed").eq("tiktok_id", r.tiktokId).eq("user_id", context.userId).maybeSingle();
    return { ...r, alreadyImported: !!existing && !existing.removed };
  });

export const importSoundCloud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const r = await resolveSoundCloud(data.url);
    const { data: existing } = await supabase.from("tracks").select("id, removed").eq("tiktok_id", r.tiktokId).eq("user_id", userId).maybeSingle();
    if (existing && !existing.removed) return { id: existing.id, duplicate: true };

    const audio = await downloadSoundCloud(r.sourceUrl);
    const audioPath = `${userId}/${r.tiktokId}.${audio.ext}`;
    const up = await supabase.storage.from("audio").upload(audioPath, audio.bytes, { contentType: audio.type, upsert: true });
    if (up.error) throw new Error(`Saving audio failed: ${up.error.message}`);

    let coverPath: string | null = null;
    if (r.coverUrl) {
      try {
        const c = await fetch(r.coverUrl);
        if (c.ok) {
          const p = `${userId}/${r.tiktokId}.jpg`;
          const cu = await supabase.storage.from("audio").upload(p, await c.arrayBuffer(), { contentType: "image/jpeg", upsert: true });
          if (!cu.error) coverPath = p;
        }
      } catch {}
    }
    const { data: last } = await supabase.from("tracks").select("position").eq("user_id", userId).order("position", { ascending: false }).limit(1).maybeSingle();
    const { data: saved, error } = await supabase.from("tracks").upsert({
      user_id: userId, tiktok_id: r.tiktokId, source_url: r.sourceUrl, title: r.title, artist: r.artist,
      creator: r.creator, duration: r.duration, audio_path: audioPath, cover_path: coverPath,
      position: (last?.position ?? 0) + 1, removed: false,
    }, { onConflict: "user_id,tiktok_id" }).select("id").single();
    if (error) throw new Error(error.message);
    return { id: saved.id, duplicate: false };
  });
