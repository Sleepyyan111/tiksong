import { PlaybackOutput, type OutputSettings } from "../lib/playback-output";

// The deployed player creates detached Audio elements. It writes its old fade
// calculation to .volume on every timeupdate. Keep its controls and transport,
// but apply its saved master level and fade through the same output as Downloads.
export function adaptHostedAudio() {
  const prototype = HTMLMediaElement.prototype;
  const play = prototype.play;
  const volume = Object.getOwnPropertyDescriptor(prototype, "volume")!;
  const attached = new Set<HTMLAudioElement>();
  const previews = new WeakSet<HTMLAudioElement>();
  let startingPreview = false;
  const checkPreview = (event: Event) => {
    startingPreview = event.target instanceof Element && !!event.target.closest('button[aria-label="Play preview"]');
    if (startingPreview) setTimeout(() => { startingPreview = false; }, 0);
  };
  document.addEventListener("click", checkPreview, true);
  const settings: OutputSettings = { volume: 1, fade: false, seconds: 6 };
  const output = new PlaybackOutput(() => settings);
  let savedPlayer: string | null;
  let savedSettings: string | null;
  function readSettings(fallback: number) {
    try {
      const player = localStorage.getItem("tm-player");
      if (!player) settings.volume = fallback;
      else if (player !== savedPlayer) {
        const base = JSON.parse(player).volume;
        if (Number.isFinite(base)) settings.volume = Math.max(0, Math.min(1, base));
      }
      savedPlayer = player;
      const raw = localStorage.getItem("tm-settings");
      if (raw !== savedSettings) {
        const stored = JSON.parse(raw ?? "{}");
        settings.fade = stored.crossfade === true;
        settings.seconds = Number.isFinite(stored.crossfadeSeconds) ? stored.crossfadeSeconds : 6;
        savedSettings = raw;
      }
    } catch {
      settings.volume = fallback;
    }
  }
  function hostedPlay(this: HTMLMediaElement) {
    if (!(this instanceof HTMLAudioElement) || this.isConnected) return play.call(this);
    if (startingPreview) previews.add(this);
    if (previews.has(this)) return play.call(this);
    const audio = this;
    readSettings(volume.get!.call(audio));
    if (!attached.has(audio)) {
      attached.add(audio);
      if (output.useGain && audio.crossOrigin !== "anonymous") {
        const position = audio.currentTime;
        const src = audio.src;
        audio.crossOrigin = "anonymous";
        if (audio.currentSrc) {
          audio.load();
          if (position > 0)
            audio.addEventListener(
              "loadedmetadata",
              () => {
                if (audio.src === src) audio.currentTime = position;
              },
              { once: true },
            );
        }
      }
      Object.defineProperty(audio, "volume", {
        configurable: true,
        get: () => volume.get!.call(audio),
        set(value: number) {
          readSettings(value);
          output.update(audio);
        },
      });
    }
    output.prepare(audio);
    return play.call(audio);
  }
  prototype.play = hostedPlay;
  return () => {
    document.removeEventListener("click", checkPreview, true);
    if (prototype.play === hostedPlay) prototype.play = play;
    for (const audio of attached) Reflect.deleteProperty(audio, "volume");
    output.dispose();
  };
}
