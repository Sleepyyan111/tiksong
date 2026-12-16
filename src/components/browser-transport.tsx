import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { Cover, MiniPlayer } from "@/components/player-ui";
import { Slider } from "@/components/ui/slider";
import { usePlayer } from "@/lib/player";
import { formatTime } from "@/lib/tiktok-url";
import { cn } from "@/lib/utils";

const wide = "(min-width: 860px)";
function subscribe(listener: () => void) {
  const match = window.matchMedia(wide);
  match.addEventListener("change", listener);
  return () => match.removeEventListener("change", listener);
}

export function BrowserTransport() {
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia(wide).matches, () => false);
  return desktop ? <WideTransport /> : <MiniPlayer />;
}

function Control({ label, onClick, active, primary, children }: {
  label: string; onClick: () => void; active?: boolean; primary?: boolean; children: ReactNode;
}) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} aria-pressed={active}
    className={cn("nova-control", primary && "nova-control-primary")}>{children}</button>;
}

function WideTransport() {
  const p = usePlayer();
  const [unmutedVolume, setUnmutedVolume] = useState(.75);
  const [scrub, setScrub] = useState<{ id: string; time: number } | null>(null);
  const track = p.current;
  if (!track) return null;
  const shown = scrub?.id === track.id ? scrub.time : p.time;
  return (
    <section className="nova-wide-transport" aria-label="Music player">
      <div className="nova-wide-bar">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" aria-label="Open now playing" onClick={() => p.setNowPlayingOpen(true)}>
            <Cover track={track} className="h-12 w-12 rounded-lg" />
          </button>
          <div className="min-w-0">
            <button type="button" className="type-song block max-w-full truncate text-left" onClick={() => p.setNowPlayingOpen(true)}>{track.title}</button>
            <div className="type-meta truncate">{track.artist ?? track.creator}</div>
            {track.soundCloudStream && <a className="type-meta underline" href={track.source_url} target="_blank" rel="noopener noreferrer">SoundCloud</a>}
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex items-center justify-center gap-1">
            <Control label="Shuffle" active={p.shuffle} onClick={p.toggleShuffle}><Shuffle /></Control>
            <Control label="Previous" onClick={p.prev}><SkipBack className="fill-current" /></Control>
            <Control primary label={p.playing ? "Pause" : "Play"} onClick={p.toggle}>{p.playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}</Control>
            <Control label="Next" onClick={p.next}><SkipForward className="fill-current" /></Control>
            <Control label={`Repeat ${p.repeat}`} active={p.repeat !== "off"} onClick={p.cycleRepeat}>{p.repeat === "one" ? <Repeat1 /> : <Repeat />}</Control>
          </div>
          <div className="nova-timeline">
            <span>{formatTime(shown)}</span>
            <Slider thumbLabel="Playback position" className="min-h-6" disabled={!p.duration} min={0} max={p.duration || 1} step={.1}
              value={[shown]} onPointerCancel={() => setScrub(null)} onBlur={() => setScrub(null)}
              onValueChange={([v]) => setScrub({ id: track.id, time: v ?? 0 })}
              onValueCommit={([v]) => { p.seek(v ?? 0); setScrub(null); }} />
            <span>−{formatTime(Math.max(0, p.duration - shown))}</span>
          </div>
        </div>
        <div className="nova-volume">
          <Control label={p.volume ? "Mute" : "Unmute"} onClick={() => {
            if (p.volume) { setUnmutedVolume(p.volume); p.setVolume(0); }
            else p.setVolume(unmutedVolume);
          }}>{p.volume ? <Volume2 /> : <VolumeX />}</Control>
          <Slider thumbLabel="Volume" value={[p.volume]} max={1} step={.01} className="min-h-8" onValueChange={([v]) => p.setVolume(v ?? 0)} />
        </div>
      </div>
    </section>
  );
}
