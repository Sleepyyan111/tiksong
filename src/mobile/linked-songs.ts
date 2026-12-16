import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../integrations/supabase/client";
import { extractSoundCloudUrl, extractSpotifyUrl } from "../lib/tiktok-url";
import type { Track } from "../lib/tracks";
import type { Collection } from "./native-catalog";
import type { MusicLink } from "./music-links";

// Keep external references out of the audio table. Older players must never
// mistake a provider page or a JSON document for a playable download.
export type LinkedSong = MusicLink & { id: string; playlist: string };
const folder = (owner: string) => owner + "/linked-songs/";
const key = (owner: string) => "nova-links:" + owner;
const name = (song: LinkedSong) => song.playlist + "_" + song.id + ".json";
const storage = () => supabase.storage.from("audio");
function valid(song: LinkedSong) {
  return (
    song &&
    typeof song.url === "string" &&
    typeof song.artist === "string" &&
    typeof song.title === "string" &&
    !!song.title &&
    /^[\w-]+$/.test(song.playlist) &&
    /^link-[a-f0-9]{32}$/.test(song.id) &&
    (song.provider === "Spotify"
      ? extractSpotifyUrl(song.url)
      : song.provider === "SoundCloud" && extractSoundCloudUrl(song.url)) === song.url &&
    (!song.coverUrl ||
      /^https:\/\/(?:i\.scdn\.co|[\w-]+\.spotifycdn\.com|i\d+\.sndcdn\.com)\/[\w./-]+$/.test(
        song.coverUrl,
      ))
  );
}
function cached(owner: string): LinkedSong[] {
  try {
    const data = JSON.parse(localStorage.getItem(key(owner)) || "[]");
    return Array.isArray(data) ? data.filter(valid) : [];
  } catch {
    return [];
  }
}
export function mergeLinks(lists: Collection[], songs: Map<string, Track>, links: LinkedSong[]) {
  const own = new Map(lists.filter((p) => p.own).map((p) => [p.id, p]));
  for (const link of links) {
    const p = own.get(link.playlist);
    if (!p) continue;
    if (!p.track_ids.includes(link.id)) p.track_ids.push(link.id);
    songs.set(link.id, {
      id: link.id,
      source_url: link.url,
      title: link.title,
      artist: link.artist || link.provider,
      duration: link.duration ?? null,
      creator: null,
      tiktok_id: "",
      audio_path: "",
      cover_path: null,
      coverUrl: link.coverUrl,
      removed: false,
      position: p.track_ids.length,
      created_at: "",
    });
  }
}
async function readLinks(owner: string, previous: LinkedSong[]) {
  const files: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage().list(folder(owner).slice(0, -1), {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error || !Array.isArray(data)) throw new Error("Link sync unavailable.");
    for (const entry of data)
      if (/^[\w-]+_link-[a-f0-9]{32}\.json$/.test(entry.name)) files.push(entry.name);
    if (data.length < 100) break;
  }
  const known = new Map(previous.map((t) => [name(t), t]));
  const songs: LinkedSong[] = [];
  for (let i = 0; i < files.length; i += 4) {
    const batch = await Promise.all(
      files.slice(i, i + 4).map(async (file) => {
        const stored = known.get(file);
        if (stored) return stored;
        const { data, error } = await storage().download(folder(owner) + file);
        if (error || !data || data.size > 16384) return;
        try {
          const song = JSON.parse(await data.text()) as LinkedSong;
          if (valid(song) && name(song) === file) return song;
        } catch {
          /* One incomplete file should not hide the remaining links. */
        }
        return undefined;
      }),
    );
    for (const song of batch) if (song) songs.push(song);
  }
  return songs;
}

export function useLinkedSongs(owner: string, online: boolean, revision: number) {
  const [links, setLinks] = useState(() => cached(owner));
  const current = useRef(links);
  const generation = useRef(0);
  const replace = useCallback(
    (next: LinkedSong[]) => {
      generation.current++;
      current.current = next;
      setLinks(next);
      try {
        localStorage.setItem(key(owner), JSON.stringify(next));
      } catch {
        /* Sync remains available. */
      }
    },
    [owner],
  );
  useEffect(() => {
    if (!online || !owner) return;
    let active = true;
    const request = ++generation.current;
    void readLinks(owner, current.current)
      .then((next) => {
        if (active && request === generation.current) replace(next);
      })
      .catch(() => {}); // A link sync outage must not block the offline library.
    return () => {
      active = false;
    };
  }, [owner, online, revision, replace]);
  async function save(playlist: string, link: MusicLink) {
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(link.url)),
    );
    const id =
      "link-" + Array.from(bytes.slice(0, 16), (v) => v.toString(16).padStart(2, "0")).join("");
    const item = { ...link, id, playlist };
    if (!valid(item)) throw new Error("Invalid song link.");
    const { error } = await storage().upload(
      folder(owner) + name(item),
      new TextEncoder().encode(JSON.stringify(item)),
      { contentType: "application/json", upsert: true },
    );
    if (error) throw error;
    replace([...current.current.filter((s) => name(s) !== name(item)), item]);
  }
  async function remove(playlist: string, id?: string) {
    const files = current.current
      .filter((s) => s.playlist === playlist && (!id || s.id === id))
      .map((s) => folder(owner) + name(s));
    if (!files.length) return;
    const { error } = await storage().remove(files);
    if (error) throw error;
    replace(current.current.filter((s) => s.playlist !== playlist || (id && s.id !== id)));
  }
  return { links, save, remove };
}
