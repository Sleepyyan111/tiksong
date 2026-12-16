type Event = { currentPosition?: number };
type Widget = {
  bind(event: string, handler: (event: Event) => void): void;
  unbind(event: string): void;
  play(): void; pause(): void; seekTo(ms: number): void; setVolume(percent: number): void;
  getDuration(callback: (ms: number) => void): void;
};
type WidgetFactory = ((frame: HTMLIFrameElement) => Widget) & { Events: Record<string, string> };
let loading: Promise<WidgetFactory> | undefined;
function api() {
  const factory = () => (window as Window & { SC?: { Widget: WidgetFactory } }).SC?.Widget;
  const ready = factory();
  if (ready) return Promise.resolve(ready);
  if (!loading) loading = new Promise<WidgetFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://w.soundcloud.com/player/api.js";
    const fail = () => { clearTimeout(timer); script.remove(); loading = undefined; reject(new Error("Couldn’t load the SoundCloud player.")); };
    const timer = setTimeout(fail, 15000);
    script.onerror = fail;
    script.onload = () => { clearTimeout(timer); const sdk = factory(); if (sdk) resolve(sdk); else fail(); };
    document.head.appendChild(script);
  });
  return loading;
}

type Controls = {
  state: (playing: boolean) => void; progress: (seconds: number) => void;
  duration: (seconds: number) => void; finish: () => void; error: (message: string, refused: boolean) => void;
};

export class SoundCloudPlayback {
  private frame = document.createElement("iframe");
  private widget?: Widget;
  private events: string[] = [];
  private closed = false;
  private ready = false;
  private wantsPlay = true;
  private timer?: ReturnType<typeof setTimeout>;
  private pendingSeek?: number;
  private started = 0;
  private progressed = false;
  private lastProgress = 0;
  constructor(url: string, private volume: number, private controls: Controls) {
    this.frame.title = "SoundCloud audio";
    this.frame.allow = "autoplay";
    this.frame.tabIndex = -1;
    this.frame.setAttribute("aria-hidden", "true");
    this.frame.className = "sr-only pointer-events-none";
    this.frame.src = "https://w.soundcloud.com/player/?auto_play=false&url=" + encodeURIComponent(url);
    document.body.appendChild(this.frame);
    this.armTimeout();
    void api().then((factory) => {
      if (this.closed) return;
      const w = this.widget = factory(this.frame);
      const bind = (key: string, handler: (e: Event) => void) => {
        const event = factory.Events[key];
        if (!event) return;
        this.events.push(event);
        w.bind(event, e => { if (!this.closed) handler(e || {}); });
      };
      bind("READY", () => {
        this.ready = true;
        w.getDuration(ms => { if (!this.closed && ms > 0) controls.duration(ms / 1000); });
        this.setVolume(this.volume);
        if (this.pendingSeek !== undefined) w.seekTo(this.pendingSeek * 1000);
        if (this.wantsPlay) w.play();
      });
      bind("PLAY", () => {
        if (!this.wantsPlay) { w.pause(); return; }
        clearTimeout(this.timer);
        this.started = performance.now();
        controls.state(true);
      });
      bind("PAUSE", () => {
        controls.state(false);
        if (this.wantsPlay && !this.progressed && this.started > 0 && performance.now() - this.started < 120)
          this.fail("SoundCloud couldn’t start this recording.", true);
      });
      bind("SEEK", e => {
        if (typeof e.currentPosition === "number") controls.progress(e.currentPosition / 1000);
      });
      bind("PLAY_PROGRESS", e => {
        if (typeof e.currentPosition !== "number") return;
        if (e.currentPosition > 0) this.progressed = true;
        const now = performance.now();
        if (now - this.lastProgress < 250) return;
        this.lastProgress = now;
        controls.progress(e.currentPosition / 1000);
      });
      bind("FINISH", () => { if (this.wantsPlay) controls.finish(); });
      bind("ERROR", () => this.fail("SoundCloud couldn’t play this track. Try another result.", false));
    }).catch(() => this.fail("Couldn’t load the SoundCloud player. Try again.", false));
  }
  private armTimeout() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail("SoundCloud hasn’t started. Press Play to retry.", false), 20000);
  }
  private fail(message: string, refused: boolean) {
    if (this.closed) return;
    this.close(); this.controls.error(message, refused);
  }
  play() { this.wantsPlay = true; this.armTimeout(); if (this.ready) this.widget?.play(); }
  pause() { this.wantsPlay = false; clearTimeout(this.timer); if (this.ready) this.widget?.pause(); }
  seek(seconds: number) {
    this.pendingSeek = seconds;
    if (this.ready) this.widget?.seekTo(seconds * 1000);
  }
  setVolume(volume: number) { this.volume = volume; if (this.ready) this.widget?.setVolume(Math.round(volume * 100)); }
  close() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer);
    this.events.forEach(e => this.widget?.unbind(e)); this.frame.remove();
  }
}
