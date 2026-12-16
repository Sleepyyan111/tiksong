import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { tracksQuery, type Track } from "./tracks";
import { useSettings } from "./settings";
import { useDownloads } from "./downloads";
import { playbackSelection } from "./playback";
import { SoundCloudPlayback } from "./soundcloud-playback";
import { PlaybackOutput } from "./playback-output";
import { applyCoverColor } from "./cover-color";
import { publishMediaMetadata } from "./media-artwork";

type Repeat = "off" | "all" | "one";
export type PlayerCtx = {
  queue: Track[];
  current: Track | null;
  playing: boolean;
  time: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: Repeat;
  error: string | null;
  unavailableStreams?: ReadonlySet<string>;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (v: boolean) => void;
  playTrack: (id: string, context?: Track[], toggleIfCurrent?: boolean) => void;
  restoreTrack?: (tracks: Track[]) => void;
  toggle: () => void;
  next: () => void;
  skipTrack: (direction: 1 | -1) => void;
  prev: () => void;
  seek: (t: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
};

export const PlayerContext = createContext<PlayerCtx | null>(null);
const KEY = "tm-player";

export function PlayerProvider({ children, deviceOnly = false }: { children: ReactNode; deviceOnly?: boolean }) {
  const { data } = useQuery({ ...tracksQuery, enabled: !deviceOnly });
  const { settings } = useSettings();
  const dl = useDownloads();
  const [contextQueue, setContextQueue] = useState<Track[] | null>(null);
  const libraryQueue = useMemo(() => {
    if (deviceOnly) return dl.offline;
    const online = (data ?? []).filter((t) => !t.removed);
    const ids = new Set(online.map((t) => t.id));
    const merged = [
      ...online.map((t) => {
        const local = dl.isOffline(t.id) ? dl.localUrl(t.id) : null;
        return local?.audio ? { ...t, audioUrl: local.audio, coverUrl: local.cover ?? t.coverUrl } : t;
      }),
      ...(data ? [] : dl.offline.filter((t) => !ids.has(t.id))),
    ];
    return merged.filter((t) => t.audioUrl);
  }, [data, dl.offline, deviceOnly]);
  const queue = useMemo(() => {
    if (!contextQueue) return libraryQueue;
    const lib = new Map(libraryQueue.map((t) => [t.id, t]));
    return contextQueue.map((t) => lib.get(t.id) ?? t).filter((t) => t.audioUrl || t.soundCloudStream);
  }, [contextQueue, libraryQueue]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVol] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>("off");
  const [error, setError] = useState<string | null>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const cloud = useRef<SoundCloudPlayback | null>(null);
  const [unavailableStreams, setUnavailableStreams] = useState<Set<string>>(new Set());
  const retryTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const restoredTime = useRef<number | null>(null);
  const [restored, setRestored] = useState(false);
  const storageKey = deviceOnly ? "tm-device-player" : KEY;

  const current = queue.find((t) => t.id === currentId) ?? null;
  useEffect(() => applyCoverColor(current?.coverUrl), [current?.coverUrl]);
  useEffect(() => {
    if (current) window.tikSongMusic?.details(current.title, current.artist ?? current.creator ?? "", current.coverUrl);
  }, [current?.id, current?.title, current?.artist, current?.creator, current?.coverUrl]);

  // restore
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (s.currentId) setCurrentId(s.currentId);
      if (typeof s.shuffle === "boolean") setShuffle(s.shuffle);
      if (s.repeat) setRepeat(s.repeat);
      if (Number.isFinite(s.volume)) setVol(Math.max(0, Math.min(1, s.volume)));
      if (typeof s.time === "number") restoredTime.current = s.time;
    } catch {}
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (!restored) return;
    const save = () => {
      const position = restoredTime.current ?? audioRef.current?.currentTime ?? 0;
      try { localStorage.setItem(storageKey, JSON.stringify({
        currentId, shuffle, repeat, volume, time: settings.resumePosition ? position : 0,
      })); } catch {}
    };
    save();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [restored, storageKey, currentId, shuffle, repeat, volume, Math.floor(time / 5), playing, settings.resumePosition]);

  // The spare element can buffer the next downloaded track without disturbing playback.
  const pair = useRef<HTMLAudioElement[]>([]);
  const preferences = useRef({ volume, fade: settings.crossfade, seconds: settings.crossfadeSeconds });
  preferences.current = { volume, fade: settings.crossfade, seconds: settings.crossfadeSeconds };
  const output = useRef<PlaybackOutput | null>(null);
  if (typeof window !== "undefined" && !pair.current.length) {
    output.current = new PlaybackOutput(() => preferences.current);
    pair.current = [new Audio(), new Audio()];
    pair.current.forEach((a) => {
      if (output.current?.useGain) a.crossOrigin = "anonymous";
      a.preload = "auto";
    });
    audioRef.current = pair.current[0] ?? null;
  }
  const playAudio = (a: HTMLAudioElement) => {
    output.current?.prepare(a);
    return a.play();
  };

  // load source when track changes
  const loadedId = useRef<string | null>(null);
  useEffect(() => {
    const a = audioRef.current;
    if (deviceOnly && !dl.loading && !current && currentId && a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
      loadedId.current = null;
      restoredTime.current = null;
      setCurrentId(null);
      setNowPlayingOpen(false);
      return;
    }
    if (!a || !current?.audioUrl || loadedId.current === current.id) return;
    loadedId.current = current.id;
    a.src = current.audioUrl;
    setError(null);
    if (restoredTime.current != null) {
      const t = restoredTime.current;
      const restore = () => {
        if (restoredTime.current !== null && settings.resumePosition) a.currentTime = Math.min(t, a.duration || t);
        restoredTime.current = null;
      };
      a.addEventListener("loadedmetadata", restore, { once: true });
      return () => a.removeEventListener("loadedmetadata", restore);
    }
    return;
  }, [current?.id, current?.audioUrl, deviceOnly, dl.loading, currentId]);

  useEffect(() => {
    if (audioRef.current) output.current?.update(audioRef.current);
    cloud.current?.setVolume(volume);
  }, [volume, settings.crossfade, settings.crossfadeSeconds]);

  useEffect(() => {
    if (!deviceOnly) return;
    const active = audioRef.current;
    const standby = pair.current.find((element) => element !== active);
    if (!active || !standby) return;
    const index = queue.findIndex((track) => track.id === current?.id);
    const next = index >= 0 && !shuffle && queue.length > 1 ? queue[(index + 1) % queue.length] : undefined;
    const url = next && dl.localUrl(next.id).audio;
    if (standby.getAttribute("src") === (url ?? null) && !standby.error) {
      if (url && standby.currentTime > 0) standby.currentTime = 0;
      return;
    }
    if (standby.hasAttribute("src")) {
      standby.removeAttribute("src");
      standby.load();
    }
    if (!url) return;
    const prepare = () => { if (audioRef.current === active) standby.src = url; };
    if (!active.paused && active.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) prepare();
    else active.addEventListener("playing", prepare, { once: true });
    return () => active.removeEventListener("playing", prepare);
  }, [deviceOnly, queue, current?.id, shuffle, dl.localUrl]);

  const playTrack = useCallback((id: string, context?: Track[], toggleIfCurrent = false) => {
    const previous = audioRef.current;
    const selection = playbackSelection(id, libraryQueue, queue, context);
    if (!previous || !selection) return;
    const t = selection.track;
    // Keep an already-open recording and adopt the search queue for subsequent skips.
    if (toggleIfCurrent && loadedId.current === t.id && (cloud.current || (t.audioUrl && previous.src && !previous.error))) {
      setContextQueue(selection.context);
      if (cloud.current) {
        if (playing) cloud.current.pause(); else cloud.current.play();
      } else if (previous.paused) playAudio(previous).catch(e => setError(e.message));
      else previous.pause();
      return;
    }
    cloud.current?.close(); cloud.current = null;
    if (t.soundCloudStream) {
      previous.pause();
      loadedId.current = t.id;
      restoredTime.current = null;
      setContextQueue(selection.context);
      setCurrentId(t.id); setTime(0); setDuration(t.duration || 0); setPlaying(false); setError(null);
      cloud.current = new SoundCloudPlayback(t.source_url, preferences.current.volume, {
        state: setPlaying, progress: setTime, duration: setDuration, finish: () => handlers.current.onEnded(),
        error(message, refused) {
          cloud.current = null; setPlaying(false); setError(message);
          if (!refused) return;
          setUnavailableStreams(old => new Set(old).add(t.id));
          clearTimeout(retryTimers.current.get(t.id));
          retryTimers.current.set(t.id, setTimeout(() => {
            retryTimers.current.delete(t.id);
            setUnavailableStreams(old => { const next = new Set(old); next.delete(t.id); return next; });
          }, 600000));
        },
      });
      return;
    }
    const url = dl.localUrl(t.id).audio ?? selection.audioUrl;
    const prepared = deviceOnly && pair.current.find((element) =>
      element !== previous && element.getAttribute("src") === url && !element.error &&
      element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && element.currentTime === 0);
    const a = prepared || previous;
    setContextQueue(selection.context);
    restoredTime.current = null;
    loadedId.current = t.id;
    if (prepared) { audioRef.current = a; previous.pause(); }
    else a.src = url;
    setTime(0);
    setDuration(prepared && Number.isFinite(a.duration) ? a.duration : 0);
    setCurrentId(t.id);
    setError(null);
    playAudio(a).catch((e) => {
      // Another skip can replace the source before the previous play request settles.
      if (e.name === "AbortError" || loadedId.current !== t.id || audioRef.current !== a) return;
      if (prepared && e.name === "NotAllowedError") {
        // Some WebViews tie automatic playback permission to the original element.
        audioRef.current = previous;
        previous.src = url;
        playAudio(previous).catch((error) => {
          if (error.name !== "AbortError" && loadedId.current === t.id && audioRef.current === previous) setError(error.message);
        });
      } else setError(e.message);
    });
  }, [deviceOnly, queue, libraryQueue, dl.localUrl, playing]);

  const pickNext = useCallback(
    (dir: 1 | -1, auto = false) => {
      if (!queue.length) return null;
      if (auto && repeat === "one" && current) return current.id;
      if (shuffle) {
        const choices = queue.filter(t => t.id !== current?.id && !unavailableStreams.has(t.id));
        if (choices.length) return choices[Math.floor(Math.random() * choices.length)]!.id;
      }
      const index = queue.findIndex((t) => t.id === current?.id);
      for (let step = 1; step <= queue.length; step++) {
        const raw = index + step * dir;
        if (auto && repeat === "off" && raw >= queue.length) return null;
        const item = queue[(raw + queue.length) % queue.length];
        if (item && !unavailableStreams.has(item.id)) return item.id;
      }
      return null;
    },
    [queue, current, shuffle, repeat, unavailableStreams],
  );

  const skipTrack = useCallback((direction: 1 | -1) => {
    const id = pickNext(direction);
    if (id) playTrack(id, contextQueue ?? undefined);
  }, [pickNext, playTrack, contextQueue]);
  const next = useCallback(() => skipTrack(1), [skipTrack]);

  const prev = useCallback(() => {
    const a = audioRef.current;
    if (cloud.current && time > 3) { cloud.current.seek(0); setTime(0); return; }
    if (!current?.soundCloudStream && a && a.currentTime > 3) {
      a.currentTime = 0;
      output.current?.update(a);
      setTime(0);
      return;
    }
    skipTrack(-1);
  }, [skipTrack, time, current]);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!current) {
      if (queue[0]) playTrack(queue[0].id);
      return;
    }
    if (current.soundCloudStream) {
      if (!cloud.current) playTrack(current.id, contextQueue ?? undefined);
      else if (playing) cloud.current.pause();
      else cloud.current.play();
      return;
    }
    if (a.paused) playAudio(a).catch((e) => setError(e.message));
    else a.pause();
  }, [current, queue, playTrack, contextQueue, playing]);

  const seek = useCallback((t: number) => {
    if (cloud.current) { cloud.current.seek(t); setTime(t); return; }
    if (audioRef.current) {
      const a = audioRef.current;
      const target = Math.max(0, Math.min(t, Number.isFinite(a.duration) ? a.duration : t));
      a.currentTime = target; output.current?.update(a); setTime(target);
    }
  }, []);

  // audio events
  const handlers = useRef({ onEnded: () => {} });
  handlers.current.onEnded = () => {
    const id = pickNext(1, true);
    if (id) {
      if (id === current?.id && cloud.current) {
        cloud.current.seek(0); setTime(0); cloud.current.play();
      } else if (id === current?.id && audioRef.current) {
        audioRef.current.currentTime = 0;
        playAudio(audioRef.current).catch((e) => setError(e.message));
      } else playTrack(id, contextQueue ?? undefined);
    } else setPlaying(false);
  };

  useEffect(() => {
    const cleanups = pair.current.map((a) => {
    const live = () => !cloud.current && audioRef.current === a;
    const onTime = () => { if (live()) setTime(a.currentTime); };
    const onDur = () => live() && setDuration(a.duration || 0);
    const onPlay = () => live() && setPlaying(true);
    const onPause = () => live() && setPlaying(false);
    const onEnded = () => live() && handlers.current.onEnded();
    const onErr = () => {
      if (!live() || !a.hasAttribute("src")) return;
      a.pause();
      setPlaying(false);
      setError("This track couldn't be played");
      if (deviceOnly) setNowPlayingOpen(true);
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("durationchange", onDur);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onEnded);
    a.addEventListener("error", onErr);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("durationchange", onDur);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onEnded);
      a.removeEventListener("error", onErr);
    };
    });
    return () => {
      cloud.current?.close(); cloud.current = null;
      retryTimers.current.forEach(clearTimeout); retryTimers.current.clear();
      cleanups.forEach((c) => c());
      pair.current.forEach((a) => { a.pause(); a.removeAttribute("src"); a.load(); });
      output.current?.dispose();
    };
  }, []);

  // Media Session (lock screen / headphones)
  useEffect(() => {
    if (!("mediaSession" in navigator) || !current) return;
    return publishMediaMetadata(new MediaMetadata({
      title: current.title,
      artist: current.artist ?? current.creator ?? "",
      album: "Song",
      artwork: current.coverUrl ? [{ src: current.coverUrl, sizes: "512x512", type: "image/jpeg" }] : [],
    }), (value) => { navigator.mediaSession.metadata = value; });
  }, [current]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = playing ? "playing" : "paused";
    ms.setActionHandler("play", () => { if (!playing) toggle(); });
    ms.setActionHandler("pause", () => { if (playing) toggle(); });
    ms.setActionHandler("nexttrack", next);
    ms.setActionHandler("previoustrack", prev);
    ms.setActionHandler("seekto", (d) => d.seekTime != null && seek(d.seekTime));
  }, [playing, next, prev, seek, toggle]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !duration) return;
    try {
      navigator.mediaSession.setPositionState({ duration, position: Math.min(time, duration), playbackRate: 1 });
    } catch {}
  }, [Math.floor(time), duration]);

  const value: PlayerCtx = {
    queue,
    current,
    playing,
    time,
    duration: duration || current?.duration || 0,
    volume,
    shuffle,
    repeat,
    error,
    unavailableStreams,
    nowPlayingOpen,
    setNowPlayingOpen,
    playTrack,
    toggle,
    next,
    skipTrack,
    prev,
    seek,
    setVolume: setVol,
    toggleShuffle: () => setShuffle((s) => !s),
    cycleRepeat: () => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off")),
  };
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const c = useContext(PlayerContext);
  if (!c) throw new Error("usePlayer outside provider");
  return c;
}
