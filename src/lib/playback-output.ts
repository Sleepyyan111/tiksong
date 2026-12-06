import { endVolume } from "./playback";

export type OutputSettings = { volume: number; fade: boolean; seconds: number };
type Channel = {
  events: AbortController;
  running: boolean;
  gain?: GainNode;
  timer?: number;
};

function needsAudioGain() {
  if (typeof AudioContext === "undefined") return false;
  if ("tikSongFilePlayer" in window) return true;
  const probe = document.createElement("audio");
  probe.volume = 0.5;
  return probe.volume !== 0.5;
}

/** Music volume is relative to the device volume. Both player elements use the same preferences. */
export class PlaybackOutput {
  private readonly nativeVolume = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "volume",
  )!;
  private readonly channels = new Map<HTMLAudioElement, Channel>();
  private context: AudioContext | undefined;
  readonly useGain = needsAudioGain();

  constructor(private readonly settings: () => OutputSettings) {}

  prepare(element: HTMLAudioElement) {
    window.tikSongMusic?.select(element, () => this.wakeContext());
    if (!this.channels.has(element)) {
      const channel: Channel = { events: new AbortController(), running: false };
      this.channels.set(element, channel);
      const options = { signal: channel.events.signal };
      const sync = () => this.update(element);
      for (const event of ["loadedmetadata", "durationchange", "ratechange", "timeupdate"])
        element.addEventListener(event, sync, options);
      const transport = (event: Event) => {
        channel.running =
          event.type === "playing" ||
          (event.type === "seeked" && !element.paused && element.readyState >= 3);
        sync();
      };
      for (const event of ["playing", "pause", "ended", "waiting", "seeking", "seeked", "emptied"])
        element.addEventListener(event, transport, options);
      if (this.useGain) {
        let gain: GainNode | undefined;
        try {
          this.context ??= new AudioContext();
          gain = this.context.createGain();
          gain.connect(this.context.destination);
          this.context.createMediaElementSource(element).connect(gain);
          channel.gain = gain;
        } catch {
          // A WebView without media-element routing can still play the original audio.
          gain?.disconnect();
        }
        if (channel.gain) this.nativeVolume.set!.call(element, 1);
      }
    }
    this.wakeContext();
    this.update(element);
  }

  private wakeContext() {
    if (this.context && this.context.state !== "running")
      void this.context.resume().catch(() => {});
  }

  update(element: HTMLAudioElement) {
    const channel = this.channels.get(element);
    if (!channel) return;
    const { volume, seconds, fade } = this.settings();
    const duration = element.duration;
    const time = element.currentTime;
    const value = endVolume(volume, time, duration, fade, seconds);
    const rate = element.playbackRate;
    const advancing = channel.running && !element.paused && !element.seeking && rate > 0;
    const remaining = duration - time;
    const fading = fade && seconds > 0 && Number.isFinite(duration) && remaining > 0;
    if (channel.gain && this.context) {
      const now = this.context.currentTime;
      const gain = channel.gain.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(value, now);
      if (advancing && fading) {
        const wait = (remaining - seconds) / rate;
        if (wait > 0) gain.setValueAtTime(volume, now + wait);
        gain.linearRampToValueAtTime(0, now + remaining / rate);
      }
    } else {
      if (this.nativeVolume.get!.call(element) !== value)
        this.nativeVolume.set!.call(element, value);
      // Native media timeupdate events alone can be hundreds of milliseconds apart.
      if (advancing && fading && remaining <= seconds && channel.timer === undefined)
        channel.timer = window.setInterval(() => this.update(element), 40);
      else if ((!advancing || !fading || remaining > seconds) && channel.timer !== undefined) {
        clearInterval(channel.timer);
        delete channel.timer;
      }
    }
  }

  dispose() {
    for (const channel of this.channels.values()) {
      channel.events.abort();
      clearInterval(channel.timer);
      channel.gain?.disconnect();
    }
    this.channels.clear();
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
  }
}
