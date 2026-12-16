import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ListPlus, Loader2, Music2, Pause, Play, Search } from "lucide-react";
import { Button } from "./ui/button";
import { tracksQuery, type Track } from "@/lib/tracks";
import { usePlayer } from "@/lib/player";
import { extractSoundCloudUrl } from "@/lib/tiktok-url";
import { searchSoundCloud } from "@/lib/provider-search.functions";
import type { CloudResult } from "@/lib/provider-search.server";

export function cloudSearchTrack(hit: CloudResult, library: Track[]): Track {
  return library.find(t => !t.removed && t.audioUrl && extractSoundCloudUrl(t.source_url) === hit.url) ?? {
    id: "soundcloud:" + hit.url, source_url: hit.url, title: hit.title, artist: hit.artist,
    duration: hit.duration || null, creator: null, tiktok_id: "", audio_path: "", cover_path: null,
    coverUrl: hit.cover, removed: false, position: 0, created_at: "", soundCloudStream: true,
  };
}

export function CloudSearch({ initial, spotify, select }: { initial: string; spotify: boolean; select: (hit: CloudResult) => void }) {
  const [input, setInput] = useState(initial);
  const [query, setQuery] = useState(initial);
  const search = useServerFn(searchSoundCloud);
  const player = usePlayer();
  const { data: library = [] } = useQuery(tracksQuery);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 350);
    return () => clearTimeout(timer);
  }, [input]);
  const result = useQuery({ queryKey: ["soundcloud-search", query], enabled: query.length >= 2,
    queryFn: () => search({ data: query }), staleTime: 60000, retry: false });
  const rows = (input.trim() === query ? result.data ?? [] : []).map(hit => {
    const track = cloudSearchTrack(hit, library);
    const unavailable = !!track.soundCloudStream && (hit.embedBlocked || player.unavailableStreams?.has(track.id));
    return { hit, track, unavailable };
  });
  const playable = rows.filter(r => !r.unavailable).map(r => r.track);
  return <section className="mt-5 space-y-3">
    {spotify && <p className="type-meta">Choose the SoundCloud recording that matches your Spotify track.</p>}
    <label className="flex items-center gap-2 rounded-2xl bg-secondary px-4">
      <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true"/>
      <input type="search" aria-label="Search SoundCloud" placeholder="Search songs and artists" maxLength={120}
        value={input} onChange={event => setInput(event.target.value)} className="h-12 flex-1 min-w-0 bg-transparent outline-none"/>
    </label>
    {input.trim().length >= 2 && (query !== input.trim() || result.isLoading) && <p role="status" className="type-meta flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin"/>Searching SoundCloud…</p>}
    {query === input.trim() && result.isError && <p role="alert" className="type-meta">{result.error.message} <button className="underline" onClick={() => void result.refetch()}>Retry</button></p>}
    {input.trim() === query && result.isSuccess && !rows.length && <p className="type-meta">No matching tracks.</p>}
    {rows.map(({ hit, track, unavailable }) => {
      const current = player.current?.id === track.id;
      const isPlaying = current && player.playing;
      const action = isPlaying ? "Pause" : "Play";
      return <div key={track.id} className="flex items-center gap-1">
        <button type="button" disabled={unavailable} aria-label={action + " " + hit.title}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-2 text-left disabled:opacity-45 hover:bg-secondary/40"
          onClick={() => player.playTrack(track.id, playable, true)}>
          {hit.cover ? <img alt="" loading="lazy" src={hit.cover} width="44" height="44" className="size-11 rounded-xl object-cover"/>
            : <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary"><Music2 className="size-5"/></span>}
          <span className="flex-1 min-w-0"><span className={"block truncate font-semibold " + (current ? "text-primary" : "")}>{hit.title}</span>
            <span className="block truncate type-meta">{unavailable ? "Unavailable on SoundCloud" : hit.artist}</span></span>
          {isPlaying ? <Pause className="size-4 shrink-0"/> : <Play className="size-4 shrink-0"/>}
        </button>
        <Button size="icon" variant="ghost" aria-label={"Add " + hit.title + " to a playlist"}
          disabled={track.soundCloudStream && hit.restricted} onClick={() => select(hit)}><ListPlus className="size-5"/></Button>
      </div>;
    })}
  </section>;
}
