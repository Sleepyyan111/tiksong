import { prepareMediaThumbnail } from "../lib/media-artwork";

type Command = "interrupt" | "resume" | "cancel" | "pause" | "play" | "next" | "previous";
type PlaybackReport = { mode: string; title: string; artist: string; time: number; duration: number; cover?: string };

declare global {
  interface Window {
    tikSongMusic?: ReturnType<typeof musicController>;
    webkit?: { messageHandlers?: { tikSongPlayback?: { postMessage: (value: string) => void } } };
  }
}

export function musicController(report: (state: PlaybackReport) => void) {
  let active: HTMLAudioElement | undefined;
  let previousPause: (() => void) | undefined;
  let pauseProperty: PropertyDescriptor | undefined;
  let wakeOutput: (() => void) | undefined;
  let events: AbortController | undefined;
  let wanted = false;
  let held: string | null = null;
  let manualPause = false;
  let lastReport = "";
  let lastCover = "";
  let title = "", artist = "", coverSource = "", thumbnail = "";
  let cancelCover: (() => void) | undefined;
  let starting = false;
  function send(force = false) {
    if (!active) return;
    const meta = navigator.mediaSession?.metadata;
    const time = active.currentTime || 0;
    const mode = active.ended || active.error || !active.src ? "ended" :
      held !== null ? "interrupted" : starting ? "starting" : active.paused ? (wanted ? "suspended" : "paused") : "playing";
    const state: PlaybackReport = { mode, title: title || meta?.title || "", artist: artist || meta?.artist || "",
      time, duration: Number.isFinite(active.duration) ? active.duration : 0 };
    const cover = thumbnail || meta?.artwork[0]?.src || "";
    const signature = JSON.stringify([mode, state.title, state.artist, state.duration, Math.floor(time / 5)]);
    if (!force && signature === lastReport && cover === lastCover) return;
    if (force || cover !== lastCover) state.cover = cover.startsWith("data:image/") && cover.length <= 160000 ? cover : "";
    lastReport = signature;
    lastCover = cover;
    report(state);
  }
  function details(nextTitle: string, nextArtist: string, url = "") {
    title = nextTitle; artist = nextArtist;
    if (coverSource !== url) {
      cancelCover?.(); coverSource = url; thumbnail = "";
      if (url && !navigator.mediaSession) cancelCover = prepareMediaThumbnail(url, small => { thumbnail = small || ""; send(); });
    }
    send();
  }
  function stopIntent() { held = null; wanted = false; manualPause = true; starting = false; }
  function release() {
    events?.abort();
    if (active && previousPause) {
      if (pauseProperty) Object.defineProperty(active, "pause", pauseProperty);
      else Reflect.deleteProperty(active, "pause");
    }
    active = undefined;
    previousPause = undefined;
    stopIntent();
  }
  function select(audio: HTMLAudioElement, wake: () => void) {
    if (audio !== active) {
      release();
      active = audio;
      pauseProperty = Object.getOwnPropertyDescriptor(audio, "pause");
      previousPause = audio.pause.bind(audio);
      const pause = previousPause;
      Object.defineProperty(audio, "pause", { configurable: true, value: () => {
        stopIntent(); pause(); send(true);
      } });
      events = new AbortController();
      const options = { signal: events.signal };
      audio.addEventListener("playing", () => {
        starting = false;
        if (manualPause || held !== null) { pause(); return; }
        wanted = true;
        send(true);
      }, options);
      for (const event of ["pause", "timeupdate", "durationchange", "seeked"]) audio.addEventListener(event, () => send(), options);
      for (const event of ["ended", "error"]) audio.addEventListener(event, () => {
        if (audio.ended || audio.error) { stopIntent(); send(true); }
      }, options);
    }
    wakeOutput = wake;
    manualPause = false;
    wanted = true;
    held = null;
    starting = audio.paused;
    send();
  }
  function command(action: Command) {
    if (!active) return;
    if (action === "next" || action === "previous") {
      const label = action === "next" ? "Next" : "Previous";
      document.querySelector<HTMLButtonElement>(`.fixed.inset-0[aria-hidden] button[aria-label="${label}"]`)?.click();
    } else if (action === "interrupt") {
      if (wanted && !active.ended && !active.error) {
        held = active.src; previousPause?.(); send(true);
      }
    } else if (action === "cancel") {
      if (held !== null) active.pause();
    } else if (action === "pause") {
      active.pause();
    } else if (action === "play" || (held !== null && held === active.src && wanted && !active.ended && !active.error)) {
      held = null; manualPause = false; wanted = true;
      wakeOutput?.();
      void active.play().catch(() => send(true));
    } else if (action === "resume") {
      held = null; send(true);
    }
  }
  return { select, details, release, command, refresh: () => send(true) };
}

export function installBackgroundPlayback() {
  if (location.origin !== "https://tiksong.lovable.app" || window.tikSongMusic) return;
  let port: MessagePort | undefined;
  let lastIOSMode = "";
  const controller = musicController(state => {
    port?.postMessage(JSON.stringify(state));
    if (lastIOSMode !== state.mode) {
      lastIOSMode = state.mode;
      window.webkit?.messageHandlers?.tikSongPlayback?.postMessage(state.mode);
    }
  });
  window.tikSongMusic = controller;
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) { try { session.type = "playback"; } catch { /* Older WebKit uses AVAudioSession. */ } }
  window.addEventListener("message", event => {
    if (event.source || event.data !== "tiksong-media-session" || !event.ports[0]) return;
    port?.close();
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (["play", "pause", "next", "previous"].includes(data)) controller.command(data);
    };
    controller.refresh();
  });
}
