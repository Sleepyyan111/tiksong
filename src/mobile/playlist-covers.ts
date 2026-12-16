import { supabase } from "../integrations/supabase/client";
import type { Collection } from "./native-catalog";

type CoverMap = Record<string, string>;
const storage = (shared: boolean) => supabase.storage.from(shared ? "avatars" : "audio");
const folder = (owner: string) => owner + "/playlist-covers";
const cacheKey = (owner: string) => "nova-playlist-covers:" + owner;

export function cachedCovers(owner: string): CoverMap {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(owner)) || "{}") || {};
  } catch {
    return {};
  }
}

export function rememberCovers(owner: string, covers: CoverMap) {
  try {
    localStorage.setItem(cacheKey(owner), JSON.stringify(covers));
  } catch {
    // UIKit can still display the in-memory artwork.
  }
}

// Private artwork uses the account-only audio folder. Public playlists use the
// same signed-in image bucket as profiles. Fetch one index per owner and scope.
export async function fetchCovers(owner: string, lists: Collection[], signal: AbortSignal, includeFolder = false) {
  const groups = new Map<string, Collection[]>();
  const covers: CoverMap = {};
  const previous = cachedCovers(owner);
  for (const list of lists) {
    if (!list.ownerId || (!list.own && !list.isPublic)) continue;
    const key = list.ownerId + (list.isPublic ? ":public" : ":private");
    const group = groups.get(key) ?? [];
    group.push(list);
    groups.set(key, group);
  }
  const batches = [...groups.values()];
  for (let i = 0; i < batches.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(
      batches.slice(i, i + 4).map(async (group) => {
        const first = group[0]!;
        const ids = new Set(group.map((list) => list.id));
        for (let offset = 0; ; offset += 100) {
          signal.throwIfAborted();
          const { data, error } = await storage(!!first.isPublic).list(folder(first.ownerId!), {
            limit: 100,
            offset,
            sortBy: { column: "name", order: "asc" },
          });
          if (error || !Array.isArray(data)) {
            for (const id of ids) if (previous[id]) covers[id] = previous[id]!;
            return;
          }
          for (const entry of data) {
            const match = /^([\w-]+)_(\d+)-([\da-f-]+)\.jpg$/i.exec(entry.name);
            if (match && (includeFolder || ids.has(match[1]!))) covers[match[1]!] = entry.name;
          }
          if (data.length < 100) return;
        }
      }),
    );
  }
  return covers;
}

export function coverKey(name: string) {
  return "playlist-" + name.replace(/\.jpg$/, "");
}

export async function coverUrl(list: Collection, name: string) {
  const { data } = await storage(!!list.isPublic).createSignedUrl(
    folder(list.ownerId!) + "/" + name,
    3600,
  );
  return data?.signedUrl;
}

export async function uploadCover(owner: string, id: string, shared: boolean, image: Blob) {
  const name = id + "_" + Date.now() + "-" + crypto.randomUUID() + ".jpg";
  const { error } = await storage(shared).upload(folder(owner) + "/" + name, image, {
    contentType: "image/jpeg",
  });
  if (error) throw error;
  return name;
}

export async function copyCover(owner: string, id: string, name: string, shared: boolean) {
  const { data, error } = await storage(!shared).download(folder(owner) + "/" + name);
  if (error) throw error;
  return uploadCover(owner, id, shared, data);
}

export async function removeCover(owner: string, name: string, shared: boolean) {
  const { error } = await storage(shared).remove([folder(owner) + "/" + name]);
  if (error) throw error;
}
