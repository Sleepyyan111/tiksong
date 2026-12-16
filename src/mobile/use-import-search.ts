import { useEffect, useState } from "react";
import { supabase } from "../integrations/supabase/client";

import { matches } from "./native-catalog";

export type CatalogSong = { title: string; artist: string; source: string; provider: string };
export function useImportSearch(term: string, online: boolean, owner: string, endpoint = "https://tiksong.lovable.app/api/music/search") {
  const cacheKey = "tiksong-search-sounds:" + owner;
  const [cache, setCache] = useState<CatalogSong[]>(() => {
    try {
      const items = JSON.parse(localStorage.getItem(cacheKey) || "[]");
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  });
  const [offset, setOffset] = useState(0),
    [revision, retry] = useState(0);
  const [result, setResult] = useState({
    key: "",
    songs: [] as CatalogSong[],
    next: null as number | null,
    loading: false,
    failed: false,
    limited: false,
  });
  const key = term.trim();
  useEffect(() => {
    setOffset(0);
  }, [key]);
  useEffect(() => {
    if (!online || key.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setResult((prev) => ({
        ...prev,
        key,
        songs: prev.key === key ? prev.songs : [],
        next: null,
        loading: true,
        failed: false,
      }));
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) throw Error();
        const params = new URLSearchParams({ q: key, offset: String(offset) });
        const response = await fetch(endpoint + "?" + params, {
          headers: { Authorization: "Bearer " + data.session.access_token },
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const page = (await response.json()) as { songs: CatalogSong[]; next: number | null; scope?: string };
        if (!Array.isArray(page.songs)) throw Error();
        if (controller.signal.aborted) return;
        setCache((prev) => {
          const all = new Map([...page.songs, ...prev].map((s) => [s.source, s]));
          const hits = [...all.values()].slice(0, 250);
          try {
            localStorage.setItem(cacheKey, JSON.stringify(hits));
          } catch {}
          return hits;
        });
        setResult((prev) => {
          const all = new Map(
            (offset && prev.key === key ? prev.songs : []).map((hit) => [hit.source, hit]),
          );
          for (const hit of page.songs) all.set(hit.source, hit);
          return {
            key,
            songs: [...all.values()],
            next: page.next,
            limited: page.scope === "library-and-public-playlists",
            loading: false,
            failed: false,
          };
        });
      } catch {
        if (!controller.signal.aborted)
          setResult((prev) => ({ ...prev, loading: false, failed: true }));
      }
    }, 240);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, online, offset, revision, cacheKey, endpoint]);
  return {
    songs:
      !online && key.length >= 2
        ? cache.filter((s) => matches(s.title + " " + s.artist, key))
        : result.key === key && key
          ? result.songs
          : [],
    limited: online && result.key === key && result.limited,
    next: online && result.key === key ? result.next : null,
    loading: online && key.length >= 2 && (result.key !== key || result.loading),
    failed: online && result.key === key && result.failed,
    more: () => {
      if (result.next !== null) setOffset(result.next);
    },
    retry: () => retry((i) => i + 1),
  };
}
