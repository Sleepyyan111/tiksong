import { useEffect, useState } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { playlistOnlyIds } from "@/mobile/saved-membership";
import { supabase } from "@/integrations/supabase/client";

const route = getRouteApi("/_authenticated");
export function useOwner() { return route.useRouteContext().user.id; }

const accessKey = "nova-web:verified-listener";
const storageKey = () => "sb-" + new URL(import.meta.env["VITE_SUPABASE_URL"]).hostname.split(".")[0] + "-auth-token";
const listeners = new WeakMap<QueryClient, string>();
export function selectListener(client: QueryClient, owner: string) {
  const previous = listeners.get(client);
  listeners.set(client, owner);
  if (previous !== undefined && owner !== previous) client.clear();
}
export function offlineSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || "null");
    const id = saved?.access_token && saved?.refresh_token && saved?.user?.id;
    if (typeof id !== "string" || !id) return null;
    const access = localStorage.getItem(accessKey);
    return { id, allowed: access === id, banned: access === "!" + id };
  } catch { return null; }
}
export function recordAccess(owner: string, banned: boolean) {
  try {
    if (owner) localStorage.setItem(accessKey, (banned ? "!" : "") + owner);
    else localStorage.removeItem(accessKey);
  } catch { /* The website can still be used online. */ }
}
export async function signOutBrowser() {
  if (!navigator.onLine) {
    localStorage.removeItem(storageKey());
    recordAccess("", false);
    window.location.replace("/auth");
    return;
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const changed = () => setOnline(navigator.onLine);
    window.addEventListener("online", changed); window.addEventListener("offline", changed);
    return () => { window.removeEventListener("online", changed); window.removeEventListener("offline", changed); };
  }, []);
  return online;
}

export function useSavedExclusions() {
  const owner = useOwner();
  return useQuery({ queryKey: ["playlist-only", owner], queryFn: () => playlistOnlyIds(owner), staleTime: 60_000 }).data;
}

// Persist library metadata per signed-in listener. Audio and temporary signed URLs live separately.
function offlineKey(owner: string, key: readonly unknown[]) {
  if (key.length === 1 && (key[0] === "tracks" || key[0] === "playlists")) return "nova-web:" + owner + ":" + key[0];
  if (key[0] === "playlist-only" && key[1] === owner) return "nova-web:" + owner + ":playlist-only";
  return null;
}
export function restoreLibrary(client: QueryClient, owner: string) {
  for (const key of [["tracks"], ["playlists"], ["playlist-only", owner]]) {
    if (client.getQueryData(key) !== undefined) continue;
    try {
      const data = JSON.parse(localStorage.getItem(offlineKey(owner, key)!) || "null");
      if (Array.isArray(data)) client.setQueryData(key, key[0] === "playlist-only" ? new Set(data) : data, { updatedAt: 1 });
    } catch { /* Offline storage may be unavailable in private browsing. */ }
  }
}
export function rememberLibrary(client: QueryClient, owner: string) {
  function save(key: readonly unknown[], data: unknown) {
    if (listeners.get(client) !== owner) return;
    const name = offlineKey(owner, key);
    if (!name || (!Array.isArray(data) && !(data instanceof Set))) return;
    try {
      localStorage.setItem(name, JSON.stringify(data instanceof Set ? [...data] : data,
        (k, v) => k === "audioUrl" || k === "coverUrl" ? undefined : v));
    } catch { /* The in-memory library remains usable when storage is full. */ }
  }
  for (const query of client.getQueryCache().getAll()) if (query.state.status === "success") save(query.queryKey, query.state.data);
  return client.getQueryCache().subscribe(event => {
    if (event.type === "updated" && event.action.type === "success") save(event.query.queryKey, event.query.state.data);
  });
}
