import { Link } from "@tanstack/react-router";
import { useSettings } from "@/lib/settings";
import {
  ChevronDown, Link2, ListMusic, UserRound, Pause, Play, Repeat, Repeat1, Settings, Shuffle, SkipBack, SkipForward, Volume2, Music2, History, Download, CheckCircle2, Loader2,
} from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { usePlayer } from "@/lib/player";
import { formatTime } from "@/lib/tiktok-url";
import type { Track } from "@/lib/tracks";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { bindCoverSwipe, type SkipDirection } from "@/lib/cover-swipe";
import "./cover-swipe.css";
import "./song-glass.css";
import { useDownloads } from "@/lib/downloads";

export function Cover({ track, className }: { track: Track | null; className?: string }) {
  return (
    <div className={cn("song-cover relative overflow-hidden bg-secondary", className)}>
      {track?.coverUrl ? (
        <img src={track.coverUrl} alt="" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground">
          <Music2 className="h-1/3 w-1/3" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

export function Equalizer() {
  return (
    <span className="flex h-3.5 items-end gap-[2px]" aria-label="Playing">
      {[0, 0.2, 0.4].map((d) => (
        <span key={d} className="eq-bar w-[3px] h-full rounded-full bg-primary" style={{ animationDelay: `${d}s` }} />
      ))}
    </span>
  );
}

export function MiniPlayer() {
  const p = usePlayer();
  const { settings } = useSettings();
  if (!p.current) return null;
  const pct = p.duration ? (p.time / p.duration) * 100 : 0;
  return (
    <div className="mini-player fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-30 px-3">
      <div
        className="mx-auto max-w-xl overflow-hidden rounded-xl border border-border"
        style={{ backgroundColor: `color-mix(in srgb, ${settings.playerColor || "var(--artwork-color,var(--card))"} ${settings.playerColor ? 40 : 12}%, var(--card))` }}
      >
        <div className="flex items-center gap-3 p-2 pr-3">
          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => p.setNowPlayingOpen(true)}>
            <Cover track={p.current} className="h-11 w-11 shrink-0 rounded-lg" />
            <div key={p.current.id} className="player-track-details min-w-0">
              <div className="type-song truncate">{p.current.title}</div>
              <div className="type-meta truncate">{p.current.artist ?? p.current.creator}</div>
            </div>
          </button>
          {p.current.soundCloudStream && <a className="type-meta underline" href={p.current.source_url} target="_blank" rel="noopener noreferrer">SoundCloud</a>}
          <button aria-label={p.playing ? "Pause" : "Play"} onClick={p.toggle} className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground">
            {p.playing ? <Pause className="h-6 w-6 fill-current" /> : <Play className="h-6 w-6 fill-current" />}
          </button>
          <button aria-label="Next" onClick={p.next} className="p-2">
            <SkipForward className="h-5 w-5 fill-current" />
          </button>
        </div>
        <div className="h-[2px] bg-border">
          <div className="h-full origin-left bg-primary transition-transform" style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
      </div>
    </div>
  );
}

export function BottomNav() {
  const items = [
    { to: "/playlists", label: "Song", icon: ListMusic },
    { to: "/import", label: "Import", icon: Link2 },
    { to: "/profile", label: "Profile", icon: UserRound },
  ] as const;
  return (
    <nav className="glass fixed inset-x-0 bottom-0 z-30 border-t border-border pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl">
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[0.6875rem] font-semibold text-muted-foreground transition-colors data-[status=active]:text-primary"
          >
            <Icon className="h-5 w-5" strokeWidth={2} />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function DownloadPlaylistButton({ tracks, name, disabled = false }: { tracks: Track[]; name: string; disabled?: boolean }) {
  const dl = useDownloads();
  const active = tracks.filter(track => {
    const status = dl.jobs[track.id]?.status;
    return status === "queued" || status === "downloading";
  });
  const complete = tracks.length > 0 && tracks.every(track => dl.isOffline(track.id));
  const pending = tracks.filter(track => track.audioUrl && !track.soundCloudStream && !dl.isOffline(track.id));
  const label = active.length ? "Cancel playlist download" : complete ? "Playlist downloaded" : "Download playlist";
  return (
    <button aria-label={label} title={label} disabled={!active.length && (disabled || !pending.length)}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"
      onClick={() => active.length ? active.forEach(track => dl.cancel(track.id)) : dl.download(pending, name)}>
      {active.length ? <Loader2 className="size-5 motion-safe:animate-spin" /> : complete ? <CheckCircle2 className="size-5" /> : <Download className="size-4" />}
    </button>
  );
}

export function DownloadButton({ track, className }: { track: Track; className?: string }) {
  const dl = useDownloads();
  const job = dl.jobs[track.id];
  if (dl.isOffline(track.id)) {
    return (
      <button aria-label="Downloaded" onClick={() => dl.saveToDevice(track.id)} title="Save file to device" className={cn("p-2 text-primary", className)}>
        <CheckCircle2 className="h-5 w-5" />
      </button>
    );
  }
  if (job && job.status !== "error") {
    return (
      <button aria-label="Cancel download" onClick={() => dl.cancel(track.id)} className={cn("p-2 text-primary", className)}>
        <Loader2 aria-hidden="true" className="size-5 motion-safe:animate-spin" />
      </button>
    );
  }
  return (
    <button aria-label="Download" onClick={() => dl.download([track])} className={cn("p-2 text-muted-foreground", className)}>
      <Download className="h-5 w-5" />
    </button>
  );
}

export function NowPlaying({ deviceOnly = false }: { deviceOnly?: boolean }) {
  const p = usePlayer();
  const dl = useDownloads();
  const [showQueue, setShowQueue] = useState(false);
  const { settings } = useSettings();
  const t = p.current;
  const panel = useRef<HTMLDivElement>(null);
  const previewCover = useEffectEvent((direction: SkipDirection) => {
    if (!p.current || p.shuffle || p.queue.length < 2) return undefined;
    const index = p.queue.findIndex((track) => track.id === p.current!.id);
    return p.queue[(index + direction + p.queue.length) % p.queue.length]?.coverUrl;
  });
  const skipFromCover = useEffectEvent((direction: SkipDirection) => {
    if (p.current && p.queue.length > 1) p.skipTrack(direction);
  });
  useEffect(() => {
    return panel.current ? bindCoverSwipe(panel.current, skipFromCover, previewCover) : undefined;
  }, []);
  return (
    <div
      ref={panel}
      data-cover-player={t && p.queue.length > 1 ? "ready" : "unavailable"}
      data-track-id={t?.id}
      className={cn(
        "now-playing fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background transition-transform duration-300 ease-out",
        p.nowPlayingOpen ? "translate-y-0" : "translate-y-full pointer-events-none",
      )}
      aria-hidden={!p.nowPlayingOpen}
      inert={!p.nowPlayingOpen}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${settings.playerColor || "var(--artwork-color, var(--background))"} ${settings.playerColor ? 40 : 12}%, var(--background)), var(--background) 78%)` }} />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col px-7 pt-[max(env(safe-area-inset-top),16px)] pb-[max(env(safe-area-inset-bottom),24px)]">
        <div className="flex items-center justify-between py-2">
          <button aria-label="Close" onClick={() => p.setNowPlayingOpen(false)} className="-ml-2 p-2">
            <ChevronDown className="h-7 w-7" />
          </button>
          {t?.soundCloudStream ? <a href={t.source_url} target="_blank" rel="noopener noreferrer" className="type-caption underline">Playing from SoundCloud</a> : <span className="type-caption">{deviceOnly ? "Playing from Saved" : "Playing from Song"}</span>}
          <button aria-label="Queue" onClick={() => setShowQueue((s) => !s)} className={cn("-mr-2 p-2", showQueue && "text-primary")}>
            <ListMusic className="h-6 w-6" />
          </button>
        </div>

        {showQueue && p.nowPlayingOpen ? (
          <div className="player-queue mt-4 flex-1 overflow-y-auto">
            <div className="type-section mb-3">Up next</div>
            {p.queue.map((q) => (
              <button key={q.id} disabled={p.unavailableStreams?.has(q.id)} onClick={() => p.playTrack(q.id, p.queue)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-accent/60 disabled:opacity-45">
                <Cover track={q} className="h-10 w-10 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <div className={cn("type-song truncate", q.id === t?.id && "text-primary")}>{q.title}</div>
                  <div className="type-meta truncate">{q.artist ?? q.creator}</div>
                </div>
                {q.id === t?.id && p.playing && <Equalizer />}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center py-6">
            <Cover
              track={t}
              className="player-track-art aspect-square w-[min(100%,42dvh)] rounded-xl border border-border"
            />
          </div>
        )}

        <div className="player-track-details mt-2">
          <div className="text-[1.375rem] font-bold leading-tight tracking-[-0.02em] line-clamp-2">{t?.title ?? "Nothing playing"}</div>
          <div className="type-body mt-1 text-muted-foreground truncate">{t?.artist ?? t?.creator ?? ""}</div>
        </div>
        {t && !t.soundCloudStream && !deviceOnly && <div className="-mr-2 -mt-10 flex justify-end"><DownloadButton track={t} /></div>}

        <div className="mt-6">
          <Slider thumbLabel="Playback position" className="min-h-8" value={[p.time]} max={p.duration || 1} step={0.1} onValueChange={([v]) => p.seek(v ?? 0)} />
          <div className="mt-2 flex justify-between type-time">
            <span>{formatTime(p.time)}</span>
            <span>-{formatTime(Math.max(0, p.duration - p.time))}</span>
          </div>
        </div>
        {p.error && <div role="alert" className="mt-2 text-center type-meta text-destructive">
          {p.error}
          {deviceOnly && t && "tikSongFilePlayer" in window &&
            <button className="mx-auto block min-h-11 px-4 font-semibold text-primary" onClick={() => dl.saveToDevice(t.id)}>Open in iOS audio player</button>}
        </div>}

        <div className="mt-4 flex items-center justify-between">
          <button aria-label="Shuffle" onClick={p.toggleShuffle} className={cn("p-2", p.shuffle ? "text-primary" : "text-muted-foreground")}>
            <Shuffle className="h-5 w-5" />
          </button>
          <button aria-label="Previous" onClick={p.prev} className="p-2">
            <SkipBack className="h-9 w-9 fill-current" />
          </button>
          <button
            aria-label={p.playing ? "Pause" : "Play"}
            onClick={p.toggle}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95"
          >
            {p.playing ? <Pause className="h-9 w-9 fill-current" /> : <Play className="ml-1 h-9 w-9 fill-current" />}
          </button>
          <button aria-label="Next" onClick={p.next} className="p-2">
            <SkipForward className="h-9 w-9 fill-current" />
          </button>
          <button aria-label="Repeat" onClick={p.cycleRepeat} className={cn("p-2", p.repeat !== "off" ? "text-primary" : "text-muted-foreground")}>
            {p.repeat === "one" ? <Repeat1 className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
          </button>
        </div>

        <div className="player-volume mt-6 flex items-center gap-3 text-muted-foreground">
          <Volume2 className="h-4 w-4 shrink-0" />
          <Slider thumbLabel="Volume" className="min-h-11" value={[p.volume]} max={1} step={0.01} onValueChange={([v]) => p.setVolume(v ?? 1)} />
        </div>
      </div>
    </div>
  );
}
