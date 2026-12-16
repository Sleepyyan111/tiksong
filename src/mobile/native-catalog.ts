import { supabase } from "../integrations/supabase/client";
import { signTracks, type Track } from "../lib/tracks";
import { pendingPlaylistOnly, playlistOnlyIds } from "./saved-membership";

export type Collection = {
  id: string;
  name: string;
  track_ids: string[];
  own: boolean;
  ownerId?: string;
  bookmarked?: boolean;
  isPublic?: boolean;
};
export type Catalog = { tracks: Track[]; lists: Collection[]; saved: string[] };
export const emptyCatalog: Catalog = { tracks: [], lists: [], saved: [] };
const key = (owner: string) => "tiksong-native-library:" + owner;

export function readCatalog(owner: string): Catalog {
  try {
    const data = JSON.parse(localStorage.getItem(key(owner)) || "null");
    if (data && [data.tracks, data.lists, data.saved].every(Array.isArray)) return data;
  } catch {
    /* An interrupted or obsolete snapshot can be fetched again. */
  }
  return emptyCatalog;
}

export function cacheCatalog(owner: string, catalog: Catalog) {
  try {
    localStorage.setItem(
      key(owner),
      JSON.stringify(catalog, (key, value) =>
        key === "audioUrl" || key === "coverUrl" ? undefined : value,
      ),
    );
  } catch {
    /* Library still works for this session. */
  }
}

async function pages<T>(
  read: (first: number, last: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let first = 0; ; first += 250) {
    const result = await read(first, first + 249);
    if (result.error) throw result.error;
    rows.push(...(result.data ?? []));
    if (!result.data || result.data.length < 250) return rows;
  }
}

// PostgREST applies the same row-level policies as the website. Only public
// playlist members and the account's own uploads belong in this catalog.
export async function fetchCatalog(owner: string): Promise<Catalog> {
  const [lists, bookmarks, own, playlistOnly] = await Promise.all([
    pages((a, b) =>
      supabase
        .from("playlists")
        .select("id,name,user_id,is_public")
        .or("is_public.eq.true,user_id.eq." + owner)
        .order("id")
        .range(a, b),
    ),
    pages((a, b) =>
      supabase
        .from("saved_playlists")
        .select("playlist_id")
        .eq("user_id", owner)
        .order("playlist_id")
        .range(a, b),
    ),
    pages((a, b) =>
      supabase
        .from("tracks")
        .select("*")
        .eq("user_id", owner)
        .eq("removed", false)
        .order("position")
        .order("id")
        .range(a, b),
    ),
    playlistOnlyIds(owner),
  ]);
  const marked = new Set(bookmarks.map((b) => b.playlist_id));
  const membership = new Map<string, string[]>(),
    songs = new Map(own.map((t) => [t.id, t]));
  const publicIDs = new Set<string>();
  for (let i = 0; i < lists.length; i += 75) {
    const ids = lists.slice(i, i + 75).map((p) => p.id);
    const members = await pages((a, b) =>
      supabase
        .from("playlist_tracks")
        .select("playlist_id,track_id,position")
        .in("playlist_id", ids)
        .order("playlist_id")
        .order("position")
        .order("track_id")
        .range(a, b),
    );
    for (const m of members) {
      const ids = membership.get(m.playlist_id) ?? [];
      ids.push(m.track_id);
      membership.set(m.playlist_id, ids);
      if (!songs.has(m.track_id)) publicIDs.add(m.track_id);
    }
  }
  const ids = [...publicIDs];
  for (let i = 0; i < ids.length; i += 75) {
    const { data, error } = await supabase
      .from("tracks")
      .select("*")
      .in("id", ids.slice(i, i + 75))
      .eq("removed", false);
    if (error) throw error;
    for (const t of data ?? []) songs.set(t.id, t);
  }
  const tracks = [...songs.values()];
  const result = {
    tracks,
    saved: own
      .map((t) => t.id)
      .filter((id) => !playlistOnly.has(id) && !pendingPlaylistOnly(owner, id)),
    lists: lists.map((p) => ({
      id: p.id,
      name: p.name,
      own: p.user_id === owner,
      ownerId: p.user_id,
      isPublic: p.is_public,
      bookmarked: marked.has(p.id),
      track_ids: membership.get(p.id) ?? [],
    })),
  };
  const signed: Track[] = [];
  for (let i = 0; i < tracks.length; i += 100)
    signed.push(...(await signTracks(tracks.slice(i, i + 100).map((t) => ({ ...t })))));
  return { ...result, tracks: signed };
}

export function matches(text: string, search: string) {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const hay = fold(text);
  return fold(search)
    .trim()
    .split(/\s+/)
    .every((word) => hay.includes(word));
}
