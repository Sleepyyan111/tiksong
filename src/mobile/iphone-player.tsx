import { useEffect, useRef, useState, type ReactNode } from "react";
import { PlayerContext, type PlayerCtx } from "../lib/player";
import { useDownloads } from "../lib/downloads";
import { useSettings } from "../lib/settings";
import { getOfflineTrack } from "../lib/offline";
import type { Track } from "../lib/tracks";

type State = {
  id: string;
  title: string;
  artist: string;
  playing: boolean;
  time: number;
  duration: number;
  error: string;
  volume: number;
  shuffle: boolean;
  repeat: "one" | "all" | "off";
};
type Reply = { ready?: boolean; token?: string; id?: string };
type AudioWindow = Window & {
  webkit?: {
    messageHandlers?: { tikSongAudio?: { postMessage: (command: object) => Promise<Reply> } };
  };
  tsAudioState?: (state: State) => void;
};
const phone = window as AudioWindow;
export const usesIPhonePlayer = () => !!phone.webkit?.messageHandlers?.tikSongAudio;
const sendAudio = (op: string, data: object = {}) =>
  phone.webkit!.messageHandlers!.tikSongAudio!.postMessage({ op, ...data });
export const clearIPhoneQueue = () => sendAudio("halt");
const initial: State = {
  id: "",
  title: "",
  artist: "",
  playing: false,
  time: 0,
  duration: 0,
  error: "",
  volume: 1,
  shuffle: false,
  repeat: "off",
};

function encode(chunk: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1]!);
    reader.readAsDataURL(chunk);
  });
}

// Transfer each old IndexedDB download once, in acknowledged chunks. Cached native files play
// directly through AVFoundation and remain readable after the phone locks.
async function stage(id: string, owner: string, valid: () => boolean) {
  if (!valid()) return;
  const existing = await sendAudio("has", { id, owner });
  if (existing.ready || !valid()) return;
  const stored = await getOfflineTrack(id);
  if (!stored || !valid()) return;
  const { token, ready } = await sendAudio("begin", {
    id,
    owner,
    size: stored.audio.size,
    mime: stored.audio.type,
    path: stored.track.audio_path,
  });
  if (ready || !token) return;
  try {
    for (let offset = 0; offset < stored.audio.size; offset += 192 * 1024) {
      if (!valid()) throw new Error("Library changed");
      const data = await encode(stored.audio.slice(offset, offset + 192 * 1024));
      await sendAudio("chunk", { token, offset, data });
    }
    await sendAudio("finish", { token });
  } catch (e) {
    await sendAudio("abort", { token }).catch(() => {});
    throw e;
  }
}
export function IPhonePlayerProvider({ owner, children }: { owner: string; children: ReactNode }) {
  const dl = useDownloads(),
    { settings } = useSettings();
  const [state, setState] = useState<State>(initial),
    [error, setError] = useState(""),
    [queue, setQueue] = useState<Track[]>([]);
  const [open, setOpen] = useState(false);
  const [lastId, setLastId] = useState("");
  const started = useRef(false);
  const scope = useRef(false),
    transfers = useRef(new Map<string, Promise<void>>());
  function command(op: string, data: object = {}) {
    void sendAudio(op, { ...data, owner }).catch((e) => {
      if (scope.current) setError(e.message || "Playback unavailable.");
    });
  }
  function prepare(id: string) {
    let transfer = transfers.current.get(id);
    if (transfer) return transfer;
    transfer = stage(id, owner, () => scope.current).finally(() => transfers.current.delete(id));
    transfers.current.set(id, transfer);
    return transfer;
  }
  useEffect(() => {
    scope.current = true;
    phone.tsAudioState = setState;
    command("scope");
    return () => {
      scope.current = false;
      delete phone.tsAudioState;
    };
  }, [owner]);
  useEffect(() => {
    let live = true;
    void sendAudio("resumePreference", { owner, enabled: settings.resumePosition })
      .then((result) => {
        if (live) setLastId(result.id || "");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [owner, settings.resumePosition]);
  useEffect(() => {
    command("fade", { enabled: settings.crossfade, seconds: settings.crossfadeSeconds });
  }, [owner, settings.crossfade, settings.crossfadeSeconds]);
  useEffect(() => {
    const update = () => command("network", { online: navigator.onLine });
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [owner]);
  const files = useRef(new Set<string>());
  useEffect(() => {
    // Exclude other accounts' downloads. Public downloads can be promoted when explicitly played.
    const all = new Set(dl.offline.map((t) => t.id));
    for (const id of files.current) if (!all.has(id)) command("forget", { id });
    files.current = all;
    let active = true;
    (async () => {
      for (const t of dl.offline) {
        if (!active) return;
        if (t.id.startsWith("device-") || (!!owner && t.audio_path.startsWith(owner + "/")))
          await prepare(t.id).catch(() => {});
      }
    })();
    return () => {
      active = false;
    };
  }, [dl.offline, owner]);
  const loadTrack = (id: string, context: Track[] = queue, restore = false) => {
    if (!context.some((t) => t.id === id)) return;
    started.current = true;
    setError("");
    setQueue(context);
    const tracks = context.map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist || t.creator || "TikSong",
      duration: t.duration || 0,
      url: t.audioUrl?.startsWith("https://") ? t.audioUrl : "",
      local: dl.isOffline(t.id),
    }));
    command(restore ? "restoreQueue" : "queue", { id, tracks });
    const ordered = [id, ...tracks.filter((t) => t.id !== id && t.local).map((t) => t.id)];
    void (async () => {
      for (const key of ordered) {
        if (!scope.current) return;
        if (dl.isOffline(key))
          try {
            await prepare(key);
          } catch (e) {
            if (key === id && scope.current) {
              setError("Couldn’t open the downloaded song.");
              command("failed", { id: key });
            }
          }
      }
    })();
  };
  const current =
    queue.find((t) => t.id === state.id) ??
    dl.offline.find((t) => t.id === state.id) ??
    (state.id
      ? ({
          id: state.id,
          title: state.title,
          artist: state.artist,
          duration: state.duration,
        } as Track)
      : null);
  const value: PlayerCtx = {
    ...state,
    error: error || state.error || null,
    queue,
    current,
    nowPlayingOpen: open,
    setNowPlayingOpen: setOpen,
    playTrack: loadTrack,
    restoreTrack: (tracks) => {
      if (
        !started.current &&
        settings.resumePosition &&
        lastId &&
        !state.id &&
        tracks.some((t) => t.id === lastId)
      )
        loadTrack(lastId, tracks, true);
    },
    toggle: () => command("toggle"),
    next: () => command("next"),
    prev: () => command("previous"),
    skipTrack: (d) => command(d === 1 ? "next" : "skipBack"),
    seek: (time) => command("seek", { time }),
    setVolume: (volume) => command("volume", { volume }),
    toggleShuffle: () => command("shuffle"),
    cycleRepeat: () => command("repeat"),
  };
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
