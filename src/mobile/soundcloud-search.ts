import { useEffect, useState } from "react";

export type SoundCloudTrack = {
  url: string;
  title: string;
  artist: string;
  cover: string;
  art: string;
  duration?: number | undefined;
};
type Result = { query: string; tracks: SoundCloudTrack[]; error: string };

// Read the publicly displayed Tracks panel without loading its scripts or images.
export function readSoundCloudResults(markup: string): SoundCloudTrack[] {
  const template = document.createElement("template");
  template.innerHTML = markup;
  const panel = template.content.querySelector('[data-testid="tabs-panel-Tracks"]');
  if (!panel) throw new Error("SoundCloud search is unavailable. Try again.");
  const tracks = new Map<string, SoundCloudTrack>();
  const links = panel.querySelectorAll<HTMLAnchorElement>('a[data-testid="cell-entity-link"]');
  for (const link of links) {
    const path = link.getAttribute("href") || "";
    const title = link.getAttribute("aria-label")?.trim();
    if (!title || !/^\/[\w-]+\/[\w-]+$/.test(path)) continue;
    const url = "https://soundcloud.com" + path;
    const artist =
      link.querySelector('[class*="CellSubtitle"]')?.textContent?.trim() || path.split("/")[1]!;
    const src = link.querySelector("img")?.getAttribute("src") || "";
    const cover = /^https:\/\/i\d+\.sndcdn\.com\/[\w.-]+$/.test(src) ? src : "";
    const art = cover ? "sc-" + cover.slice(cover.lastIndexOf("/") + 1).replace(/\./g, "_") : "";
    const clock = Array.from(link.querySelectorAll('[class*="MetadataLabel"]'))
      .map((node) => node.textContent?.trim())
      .find((text) => text && /^(?:\d+:)?\d+:\d{2}$/.test(text));
    const duration = clock?.split(":").reduce((total, part) => total * 60 + Number(part), 0);
    if (!tracks.has(url)) tracks.set(url, { url, title, artist, cover, art, duration });
  }
  if (
    !tracks.size &&
    !/nothing matches|no (tracks|results)|couldn.t find/i.test(panel.textContent || "")
  )
    throw new Error("Couldn’t read these SoundCloud results. Try again.");
  return [...tracks.values()];
}

export function useSoundCloudSearch(input: string, active: boolean) {
  const query = input.trim().slice(0, 120);
  const [result, setResult] = useState<Result>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setResult(undefined);
    if (!active || query.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const bridge = (
          window as Window & {
            webkit?: {
              messageHandlers?: {
                novaSoundCloudSearch?: { postMessage: (q: string) => Promise<string> };
              };
            };
          }
        ).webkit?.messageHandlers?.novaSoundCloudSearch;
        if (!bridge) throw new Error("SoundCloud search is unavailable.");
        const markup = await bridge.postMessage(query);
        if (current) setResult({ query, tracks: readSoundCloudResults(markup), error: "" });
      } catch (e) {
        if (current)
          setResult({
            query,
            tracks: [],
            error: e instanceof Error ? e.message : "Couldn’t search SoundCloud. Try again.",
          });
      }
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [active, query, revision]);
  return {
    result: active && result?.query === query ? result : undefined,
    retry: () => setRevision((n) => n + 1),
  };
}
