import { afterEach, expect, it, vi } from "vitest";
import { parseCloudSearch } from "../lib/provider-search.server";
import { browserImportHandoff } from "../lib/import-handoff";
import { SoundCloudPlayback } from "../lib/soundcloud-playback";

it("returns visible public tracks in search order and distinguishes blocked embeds from imports", () => {
  const song = (slug: string, extra = {}) => ({ data: { title: slug, permalink_url: "https://soundcloud.com/test/" + slug, ...extra } });
  const state = { props: { pageProps: { initialStoreState: { entities: { tracks: {
    recommended: song("recommended"), blocked: song("blocked", { access: "blocked" }),
    noEmbed: song("no-embed", { embeddable_by: "none" }), play: song("play"),
  } } } } } };
  const links = ["no-embed", "play", "blocked", "no-embed"].map(slug =>
    '<a href="/test/' + slug + '" data-testid="cell-entity-link"></a>').join("");
  const html = '<section data-testid="tabs-panel-Tracks">' + links + '</section><script id="__NEXT_DATA__">' + JSON.stringify(state) + '</script>';
  expect(parseCloudSearch(html).map(s => [s.title, s.restricted, s.embedBlocked])).toEqual([
    ["no-embed", false, true], ["play", false, false], ["blocked", true, true],
  ]);
});

it("preserves only public recording links when handing browser discovery to Import", () => {
  const url = "https://www.tiktok.com/@artist/video/1234";
  expect(browserImportHandoff({ url })).toEqual({ url });
  for (const bad of [url + "?token=private", "https://www.tiktok.com.evil.test/@foo/video/123", "https://test@www.tiktok.com/@artist/video/123"])
    expect(browserImportHandoff({ url: bad })).toEqual({});
});

afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); vi.useRealTimers(); });

it("ignores delayed callbacks from a skipped widget and honours pause while loading", async () => {
  vi.useFakeTimers();
  const events = ["READY", "PLAY", "PAUSE", "PLAY_PROGRESS", "SEEK", "FINISH", "ERROR"] as const;
  const handlers = new Map<string, () => void>();
  const widget = { bind: (key: string, fn: () => void) => handlers.set(key, fn), unbind: vi.fn(),
    play: vi.fn(), pause: vi.fn(), setVolume: vi.fn(), getDuration: (cb: (ms: number) => void) => cb(30000) };
  vi.stubGlobal("SC", {Widget: Object.assign(() => widget, {Events: Object.fromEntries(events.map(e => [e,e]))})});
  const callbacks = { state: vi.fn(), duration: vi.fn(), progress: vi.fn(), finish: vi.fn(), error: vi.fn() };
  const stream = new SoundCloudPlayback("https://soundcloud.com/test/song", .5, callbacks);
  stream.pause();
  await Promise.resolve();
  handlers.get("READY")!();
  expect(widget.play).not.toHaveBeenCalled();
  expect(callbacks.duration).toHaveBeenCalledWith(30);
  stream.play(); handlers.get("PLAY")!();
  expect(callbacks.state).toHaveBeenCalledWith(true);
  stream.close();
  handlers.get("FINISH")!();
  expect(callbacks.finish).not.toHaveBeenCalled();
  expect(document.querySelector("iframe")).toBeNull();
});
