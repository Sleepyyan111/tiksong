import { supabase } from "../integrations/supabase/client";

// Older imports belong to Saved. A private marker per track records an explicit
// exception without changing its audio, search visibility, or other playlists.
const folder = (owner: string) => owner + "/playlist-only";
const retryKey = (owner: string, id: string) => "nova-playlist-only:" + owner + ":" + id;

export async function playlistOnlyIds(owner: string) {
  const ids = new Set<string>();
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from("audio").list(folder(owner), {
      offset,
      limit: 100,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    for (const entry of data) ids.add(entry.name);
    if (data.length < 100) return ids;
  }
}

export function pendingPlaylistOnly(owner: string, id: string) {
  return localStorage.getItem(retryKey(owner, id)) === "1";
}

export function beginPlaylistOnly(owner: string, id: string) {
  localStorage.setItem(retryKey(owner, id), "1");
}

export async function setPlaylistOnly(owner: string, id: string, only: boolean) {
  const storage = supabase.storage.from("audio");
  const path = folder(owner) + "/" + id;
  if (only) {
    // On retry the importer will now report a duplicate. Remember that it was
    // originally a new custom-playlist import until the marker is durable.
    beginPlaylistOnly(owner, id);
    const { error } = await storage.upload(path, new Blob(["{}"], { type: "application/json" }));
    if (
      error &&
      String(error.statusCode) !== "409" &&
      error.message !== "The resource already exists"
    )
      throw error;
  } else {
    const { error } = await storage.remove([path]);
    if (error) throw error;
  }
  localStorage.removeItem(retryKey(owner, id));
}
