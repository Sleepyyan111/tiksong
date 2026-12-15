import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../integrations/supabase/types";
import { downloadSoundCloud, resolveSoundCloud } from "./soundcloud.server";

type Listener = { supabase: SupabaseClient<Database>; userId: string };

// Keep the same server logic for the browser form and the native JSON route.
// Both callers supply a verified listener and that listener's RLS client.
export const publicTrack =
  /^https:\/\/soundcloud\.com\/(?!(?:search|discover|you|stations|charts|tags|sets)\/)[\w-]+\/(?!sets$)[\w-]+$/i;

async function lookup({ supabase, userId }: Listener, url: string) {
  const song = await resolveSoundCloud(url);
  const source = song.sourceUrl
    .replace(/^https:\/\/(?:www\.|m\.)soundcloud\.com\//i, "https://soundcloud.com/")
    .replace(/\/$/, "");
  if (!publicTrack.test(source)) throw new Error("Paste a link to a single SoundCloud track.");
  if (!/^sc_\d+$/.test(song.tiktokId)) throw new Error("SoundCloud returned incomplete metadata.");
  const { data: existing, error } = await supabase
    .from("tracks")
    .select("id, removed")
    .eq("tiktok_id", song.tiktokId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Couldn't check your library.");
  return { song, existing: existing && !existing.removed ? existing : null };
}

export async function previewTrack(listener: Listener, url: string) {
  const { song, existing } = await lookup(listener, url);
  return { ...song, alreadyImported: !!existing };
}

export async function importTrack(listener: Listener, url: string) {
  const { song, existing } = await lookup(listener, url);
  if (existing) return { id: existing.id, duplicate: true };

  const { supabase, userId } = listener;
  const audio = await downloadSoundCloud(song.sourceUrl);
  const audioPath = `${userId}/${song.tiktokId}.${audio.ext}`;
  const bucket = supabase.storage.from("audio");
  const upload = await bucket.upload(audioPath, audio.bytes, {
    contentType: audio.type,
    upsert: true,
  });
  if (upload.error) throw new Error("Couldn't save the audio to your library.");

  let coverPath: string | null = null;
  if (song.coverUrl) {
    try {
      const cover = await fetch(song.coverUrl);
      if (cover.ok) {
        const path = `${userId}/${song.tiktokId}.jpg`;
        const result = await bucket.upload(path, await cover.arrayBuffer(), {
          contentType: "image/jpeg",
          upsert: true,
        });
        if (!result.error) coverPath = path;
      }
    } catch {
      // Artwork is optional.
    }
  }
  const { data: last } = await supabase
    .from("tracks")
    .select("position")
    .eq("user_id", userId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: saved, error } = await supabase
    .from("tracks")
    .upsert(
      {
        user_id: userId,
        tiktok_id: song.tiktokId,
        source_url: song.sourceUrl,
        title: song.title,
        artist: song.artist,
        creator: song.creator,
        duration: song.duration,
        audio_path: audioPath,
        cover_path: coverPath,
        position: (last?.position ?? 0) + 1,
        removed: false,
      },
      { onConflict: "user_id,tiktok_id" },
    )
    .select("id")
    .single();
  if (error || !saved?.id) throw new Error("Couldn't save the track to your library.");
  return { id: saved.id, duplicate: false };
}
