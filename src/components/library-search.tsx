import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ListMusic, Play, Search, X } from "lucide-react";
import { useOnline, useOwner } from "@/lib/browser-library";
import { discoverQuery, playlistsQuery, savedPlaylistsQuery } from "@/lib/library";
import { tracksQuery } from "@/lib/tracks";
import { useDownloads } from "@/lib/downloads";
import { usePlayer } from "@/lib/player";
import { useImportSearch } from "@/mobile/use-import-search";
import { Cover } from "./player-ui";

export function LibrarySearch() {
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const online = useOnline(), owner = useOwner(), player = usePlayer(), downloads = useDownloads();
  const { data: tracks = [] } = useQuery(tracksQuery);
  const { data: own = [] } = useQuery(playlistsQuery), { data: saved = [] } = useQuery(savedPlaylistsQuery);
  const { data: discovered = [] } = useQuery(discoverQuery());
  const remote = useImportSearch(term, online, owner, "/api/music/search");
  const [submitted,setSubmitted] = useState("");
  useEffect(() => { const timer = setTimeout(() => setSubmitted(term), 240); return () => clearTimeout(timer); }, [term]);
  const { data: publicLists = [] } = useQuery({
    queryKey: ["playlist-name-search", submitted], enabled: online && submitted.length >= 2,
    queryFn: async ({ signal }) => {
      const { supabase } = await import("@/integrations/supabase/client");
      const needle = submitted.replace(/[\\%_]/g, c => "\\" + c);
      const { data, error } = await supabase.from("playlists").select("id,name").eq("is_public", true)
        .ilike("name", "%" + needle + "%").order("name").limit(30).abortSignal(signal);
      if (error) throw error;
      return data;
    }, staleTime: 60_000
  });
  const songs = tracks.filter(t => !t.removed && (t.title + " " + (t.artist || t.creator || "")).toLocaleLowerCase().includes(term));
  const queue = songs.filter(t => online || downloads.isOffline(t.id));
  const lists = [...new Map([...own, ...saved, ...discovered, ...publicLists].filter(p => p.name.toLocaleLowerCase().includes(term)).map(p => [p.id, p])).values()];
  const ownSources = new Set(songs.map(t => t.source_url)), imported = remote.songs.filter(t => !ownSources.has(t.source));
  return <section aria-label="Search music and playlists" className="mt-4">
    <div className="relative flex h-11 items-center gap-2 rounded-xl bg-secondary px-3">
      <Search className="size-4 shrink-0 text-muted-foreground" />
      <input type="search" aria-label="Search songs and playlists" placeholder="Search songs and playlists" value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      {query && <button aria-label="Clear search" onClick={() => setQuery("")}><X className="size-4" /></button>}
    </div>
    {term && <div className="mt-4 border-b border-border pb-3">
      {lists.length > 0 && <><h2 className="type-caption mb-1">Playlists</h2>{lists.map(p => <Link key={p.id} to="/playlists/$id" params={{id:p.id}} className="flex items-center gap-3 rounded-lg py-2"><ListMusic className="size-4 text-muted-foreground"/><span className="flex-1">{p.name}</span><ChevronRight className="size-4"/></Link>)}</>}
      {songs.length > 0 && <><h2 className="type-caption mt-3">Your songs</h2>{songs.map(t => <button key={t.id} disabled={!online && !downloads.isOffline(t.id)} className="flex w-full items-center gap-3 py-2 text-left disabled:opacity-40" onClick={() => player.playTrack(t.id, queue)}><Cover track={t} className="size-10 shrink-0 rounded-lg"/><span className="min-w-0 flex-1"><span className={"block truncate " + (t.id === player.current?.id ? "text-primary" : "")}>{t.title}</span><small className="text-muted-foreground">{t.artist || t.creator}</small></span><Play className="size-4"/></button>)}</>}
      {imported.length > 0 && <><h2 className="type-caption mt-3">Imported songs</h2>{imported.map(t => <Link key={t.source} to="/import" search={{url:t.source}} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1"><span className="block truncate">{t.title}</span><small className="text-muted-foreground">{t.artist} · {t.provider}</small></span><ChevronRight className="size-4"/></Link>)}</>}
      {remote.next !== null && <button onClick={remote.more} className="type-meta py-2">More imported songs</button>}
      {remote.limited && <p className="type-meta">Showing your library and public playlists.</p>}
      {remote.failed && <button onClick={remote.retry} className="type-meta py-2">Retry imported-song search</button>}
      {!lists.length && !songs.length && !imported.length && <p role="status" className="type-meta">{remote.loading ? "Searching…" : "No matches"}</p>}
    </div>}
  </section>;
}
