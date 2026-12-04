const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36" };
let cachedId: { id: string; at: number } | null = null;

async function clientId(force = false) {
  if (!force && cachedId && Date.now() - cachedId.at < 6 * 3600_000) return cachedId.id;
  const html = await (await fetch("https://soundcloud.com/discover", { headers: UA })).text();
  const scripts = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g)].map((m) => m[0]).reverse();
  for (const s of scripts) {
    const m = (await (await fetch(s, { headers: UA })).text()).match(/client_id:"([A-Za-z0-9]{20,})"/);
    if (m) { cachedId = { id: m[1]!, at: Date.now() }; return m[1]!; }
  }
  throw new Error("SoundCloud is unavailable right now — try again later.");
}

async function resolveRaw(url: string) {
  // Short links (on.soundcloud.com) redirect to the full track URL.
  if (/on\.soundcloud\.com/i.test(url)) url = (await fetch(url, { headers: UA, redirect: "follow" })).url.split("?")[0]!;
  for (const force of [false, true]) {
    const cid = await clientId(force);
    const res = await fetch(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(url)}&client_id=${cid}`, { headers: UA });
    if (res.status === 401 || res.status === 403) continue;
    if (res.status === 404) throw new Error("That SoundCloud track couldn't be found (it may be private).");
    if (!res.ok) throw new Error(`SoundCloud returned ${res.status}`);
    const d: any = await res.json();
    if (d.kind !== "track") throw new Error("Paste a link to a single SoundCloud track, not a playlist or profile.");
    return { d, cid, url };
  }
  throw new Error("SoundCloud is unavailable right now — try again later.");
}

export async function resolveSoundCloud(url: string) {
  const { d, url: full } = await resolveRaw(url);
  return {
    tiktokId: `sc_${d.id}`,
    title: String(d.title || "Untitled"),
    artist: d.publisher_metadata?.artist || d.user?.username || null,
    creator: d.user?.username || null,
    duration: d.duration ? Math.round(d.duration / 1000) : null,
    coverUrl: (d.artwork_url || d.user?.avatar_url || "").replace("-large.", "-t500x500.") || null,
    sourceUrl: full,
  };
}

/** Downloads the full track audio; returns bytes plus content type and file extension. */
export async function downloadSoundCloud(url: string) {
  const { d, cid } = await resolveRaw(url);
  const tcs: any[] = d.media?.transcodings ?? [];
  if (d.policy === "SNIP" || tcs.every((t) => t.snipped)) throw new Error("Only a preview of this track is available on SoundCloud, so it can't be imported.");
  const pick = tcs.find((t) => t.format?.protocol === "progressive")
    ?? tcs.filter((t) => t.format?.protocol === "hls" && /mp4|mpeg/.test(t.format?.mime_type)).sort((a, b) => (b.preset?.includes("160") ? 1 : 0) - (a.preset?.includes("160") ? 1 : 0))[0];
  if (!pick) throw new Error("This track can't be downloaded from SoundCloud.");
  const s = await fetch(`${pick.url}?client_id=${cid}&track_authorization=${d.track_authorization ?? ""}`, { headers: UA });
  const streamUrl = ((await s.json()) as any)?.url;
  if (!streamUrl) throw new Error("SoundCloud didn't provide audio for this track.");
  const mp4 = /mp4/.test(pick.format.mime_type);
  const type = mp4 ? "audio/mp4" : "audio/mpeg", ext = mp4 ? "m4a" : "mp3";
  if (pick.format.protocol === "progressive") return { bytes: new Uint8Array(await (await fetch(streamUrl)).arrayBuffer()), type, ext };

  const list = await (await fetch(streamUrl)).text();
  const urls = [...list.matchAll(/#EXT-X-MAP:URI="([^"]+)"/g)].map((m) => m[1]!)
    .concat(list.split("\n").filter((l) => l && !l.startsWith("#")));
  const parts: Uint8Array[] = [];
  for (let i = 0; i < urls.length; i += 6) {
    const batch = await Promise.all(urls.slice(i, i + 6).map(async (u) => {
      const r = await fetch(new URL(u, streamUrl).toString());
      if (!r.ok) throw new Error(`Audio download failed (${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    }));
    parts.push(...batch);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  if (total > 80 * 1024 * 1024) throw new Error("Audio file is too large");
  const bytes = new Uint8Array(total);
  let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  return { bytes, type, ext };
}
