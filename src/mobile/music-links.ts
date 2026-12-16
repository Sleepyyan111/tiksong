import { useEffect, useState } from "react";
import { extractSoundCloudUrl, extractSpotifyUrl } from "../lib/tiktok-url";
import type { SoundCloudTrack } from "./soundcloud-search";

export type MusicLink = {
  provider: "Spotify" | "SoundCloud";
  url: string;
  title: string;
  artist: string;
  coverUrl?: string | undefined;
  duration?: number | undefined;
  restricted?: boolean;
  downloadable?: boolean;
};
type Metadata = Partial<MusicLink> & { meta?: string };
type LinkBridge = { postMessage: (value: { url: string; open: boolean }) => Promise<Metadata> };
function bridge() {
  return (window as Window & { webkit?: { messageHandlers?: { novaTrackLink?: LinkBridge } } })
    .webkit?.messageHandlers?.novaTrackLink;
}
const clean = (s: unknown) => (typeof s === "string" ? s.trim().slice(0, 240) : "");
export function parseMusicLink(data: Metadata): MusicLink {
  const spotify = extractSpotifyUrl(data.url || "");
  const url = spotify || extractSoundCloudUrl(data.url || "");
  if (!url || url.includes("://spotify.link/") || url.includes("://on.soundcloud.com/"))
    throw new Error("Share a public song link from Spotify or SoundCloud.");
  const tags = document.createElement("template");
  tags.innerHTML = data.meta || "";
  const meta = (key: string) =>
    clean(
      tags.content
        .querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')
        ?.getAttribute("content"),
    );
  const title = clean(data.title) || meta("og:title");
  if (!title || title === "Spotify" || title === "SoundCloud")
    throw new Error("This song isn't available. Check the link and try again.");
  const description = meta("og:description");
  const artist =
    clean(data.artist) ||
    (spotify
      ? description.split(/\s+[·•]\s+/)[0]
      : description.match(/ by (.+?) #np on #SoundCloud/i)?.[1]) ||
    "";
  const cover = data.coverUrl || meta("og:image");
  const duration = Number(data.duration || meta("music:duration"));
  return {
    url,
    title,
    artist,
    provider: spotify ? "Spotify" : "SoundCloud",
    coverUrl:
      /^https:\/\/(?:i\.scdn\.co|[\w-]+\.spotifycdn\.com|i\d+\.sndcdn\.com)\/[\w./-]+$/.test(cover)
        ? cover
        : undefined,
    duration: duration > 0 && duration < 86400 ? Math.round(duration) : undefined,
    restricted: data.restricted === true,
    downloadable: data.downloadable === true,
  };
}

const cache = new Map<string, Promise<MusicLink>>();
export function inspectLink(input: string) {
  const url = extractSpotifyUrl(input) || extractSoundCloudUrl(input);
  const api = bridge();
  if (!url || !api) return Promise.reject(new Error("Couldn't read this track link."));
  const previous = cache.get(url);
  if (previous) return previous;
  const lookup = api
    .postMessage({ url, open: false })
    .then(parseMusicLink)
    .catch((e) => {
      cache.delete(url);
      throw new Error(e?.message || "Couldn't read this track link. Try again.");
    });
  if (cache.size >= 60) cache.delete(cache.keys().next().value!);
  cache.set(url, lookup);
  return lookup;
}
export async function openOriginal(link: MusicLink) {
  const api = bridge();
  if (!api) throw new Error("Open this link on iPhone.");
  await api.postMessage({ url: link.url, open: true });
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const mainTitle = (link: MusicLink) =>
  link.title.replace(/\s+[([]?(?:feat\.?|ft\.?|featuring)\s.+$/i, "").trim();
export function versionQuery(link: MusicLink) {
  const title = mainTitle(link);
  return (link.provider === "Spotify" && link.artist ? title + " " + link.artist : title).slice(
    0,
    120,
  );
}
export function rankVersions(link: MusicLink, hits: SoundCloudTrack[]) {
  const title = fold(link.title),
    artist = fold(link.artist);
  const words = fold(mainTitle(link)).split(" ").filter(Boolean);
  const relevant = (hit: SoundCloudTrack) => {
    if (hit.url === link.url) return false;
    if (!words.length) return hit.title === link.title;
    const found = new Set(fold(hit.title).split(" "));
    return words.filter((w) => found.has(w)).length >= Math.ceil(words.length * 0.75);
  };
  const score = (hit: SoundCloudTrack) => {
    const name = fold(hit.title);
    const sameArtist = artist && (fold(hit.artist) === artist || name.includes(artist));
    const seconds =
      link.duration && hit.duration ? Math.abs(link.duration - hit.duration) : undefined;
    return (
      (name === title ? 40 : name.includes(title) ? 20 : 0) +
      (sameArtist ? 20 : 0) +
      (seconds === undefined ? 0 : seconds <= 4 ? 24 : seconds <= 12 ? 8 : -12) -
      (/\b(?:cover|remix|instrumental|slowed|sped up)\b/.test(name) && name !== title ? 15 : 0)
    );
  };
  return hits.filter(relevant).sort((a, b) => score(b) - score(a));
}

type Candidate = SoundCloudTrack & { info?: MusicLink | undefined };
// Only inspect a short, ranked list when the listener asks for alternatives.
// Do not probe every result for ordinary searches or auto-pick a different recording.
export function useVersions(link?: MusicLink, hits?: SoundCloudTrack[]) {
  const [state, setState] = useState<{
    url: string;
    hits: SoundCloudTrack[];
    ready: Candidate[];
  }>();
  useEffect(() => {
    if (!link || !hits) return;
    let active = true;
    const ranked = rankVersions(link, hits).slice(0, 6);
    void (async () => {
      const ready: Candidate[] = [];
      for (let i = 0; i < ranked.length && active; i += 3) {
        const batch = await Promise.all(
          ranked.slice(i, i + 3).map(async (hit) => ({
            ...hit,
            info: await inspectLink(hit.url).catch(() => undefined),
          })),
        );
        if (!active) return;
        for (const candidate of batch) if (!candidate.info?.restricted) ready.push(candidate);
        if (ready.length || i + 3 >= ranked.length)
          setState({
            url: link.url,
            hits,
            ready: [...ready].sort(
              (a, b) => Number(!!b.info?.downloadable) - Number(!!a.info?.downloadable),
            ),
          });
        if (ready.length >= 3) break;
      }
      if (!ranked.length && active) setState({ url: link.url, hits, ready: [] });
    })();
    return () => {
      active = false;
    };
  }, [link, hits]);
  return state && state.url === link?.url && state.hits === hits ? state.ready : undefined;
}
