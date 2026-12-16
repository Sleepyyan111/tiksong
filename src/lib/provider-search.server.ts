export type CloudResult = {
  url: string; title: string; artist: string; cover: string; duration: number;
  restricted: boolean; embedBlocked: boolean;
};

type PublicSong = {
  permalink_url?: string; title?: string; artwork_url?: string; duration?: number;
  user?: { username?: string; avatar_url?: string }; sharing?: string; policy?: string;
  access?: string; streamable?: boolean; embeddable_by?: string; state?: string;
};

export function parseCloudSearch(html: string): CloudResult[] {
  const match = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  const state = match?.[1] && JSON.parse(match[1]).props?.pageProps?.initialStoreState?.entities?.tracks;
  if (!state || typeof state !== "object") throw new Error("SoundCloud search is unavailable. Try again.");
  const byUrl = new Map<string, CloudResult>();
  for (const row of Object.values(state) as { data?: PublicSong }[]) {
    const t = row?.data;
    if (!t || !t.title || !t.permalink_url || !/^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/.test(t.permalink_url) || t.sharing === "private") continue;
    const restricted = ["BLOCK", "SNIP"].includes(t.policy ?? "") || ["blocked", "preview"].includes(t.access ?? "") ||
      t.streamable === false || ["failed", "processing"].includes(t.state ?? "");
    const cover = t.artwork_url || t.user?.avatar_url || "";
    byUrl.set(t.permalink_url, {
      url: t.permalink_url, title: t.title, artist: t.user?.username || "",
      duration: Math.max(0, Math.round((Number(t.duration) || 0) / 1000)),
      cover: /^https:\/\/i\d+\.sndcdn\.com\/[\w.-]+$/.test(cover) ? cover : "",
      restricted, embedBlocked: restricted || ["none", "me"].includes(t.embeddable_by ?? ""),
    });
  }
  // The entity map may include recommendations; only return tracks in the visible results panel.
  const panel = html.split(/data-testid=["']tabs-panel-Tracks["']/i)[1]?.split(/<\/section>/i)[0];
  if (!panel) throw new Error("Couldn’t read the SoundCloud results.");
  const results = new Map<string, CloudResult>();
  for (const link of panel.matchAll(/<a\b[^>]{0,4096}>/gi)) {
    if (!/data-testid=["']cell-entity-link["']/i.test(link[0])) continue;
    const path = link[0].match(/\bhref=["'](\/[\w-]+\/[\w-]+)["']/i)?.[1];
    const hit = path && byUrl.get("https://soundcloud.com" + path);
    if (hit) results.set(hit.url, hit);
  }
  if (!results.size && !/nothing matches|no (tracks|results)|couldn.t find/i.test(panel)) throw new Error("Couldn’t read the SoundCloud results.");
  return [...results.values()].slice(0, 20);
}

export async function cloudResults(query: string) {
  const response = await fetch("https://m.soundcloud.com/search/sounds?q=" + encodeURIComponent(query), {
    headers: { Accept: "text/html" }, signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(response.status === 429 ? "SoundCloud is busy. Try again shortly." : "Couldn’t reach SoundCloud.");
  return parseCloudSearch(await response.text());
}

export async function spotifyTitle(url: string) {
  const response = await fetch("https://open.spotify.com/oembed?url=" + encodeURIComponent(url), { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("Couldn’t read that Spotify track. Try searching its title.");
  const data = await response.json() as { title?: string };
  if (!data.title?.trim()) throw new Error("Couldn’t find the title of that Spotify track.");
  return data.title.trim().slice(0, 120);
}
