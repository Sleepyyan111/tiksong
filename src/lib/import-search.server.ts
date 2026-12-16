import { createClient } from "@supabase/supabase-js";
import type { Database } from "../integrations/supabase/types";
import { supabaseAdmin } from "../integrations/supabase/client.server";

export function catalogSource(
  raw: string,
): { provider: "TikTok" | "SoundCloud"; url: string } | null {
  let link: URL;
  try {
    link = new URL(raw);
  } catch {
    return null;
  }
  if (link.protocol !== "https:" || link.username || link.password || link.port) return null;
  const path = link.pathname.replace(/\/$/, "");
  if (
    /^(www\.|m\.)?soundcloud\.com$/.test(link.hostname) &&
    /^\/[\w-]+\/[\w-]+$/.test(path) &&
    !link.searchParams.has("secret_token")
  )
    return { provider: "SoundCloud", url: "https://soundcloud.com" + path };
  if (
    /^(www\.|m\.)?tiktok\.com$/.test(link.hostname) &&
    /^\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+)$/.test(path)
  )
    return { provider: "TikTok", url: "https://www.tiktok.com" + path };
  if (/^v[mt]\.tiktok\.com$/.test(link.hostname) && /^\/[\w-]+$/.test(path))
    return { provider: "TikTok", url: link.origin + path + "/" };
  return null;
}

type Hit = { source: string; title: string; artist: string; provider: string };
async function publicSound(raw: string): Promise<Hit | null> {
  const song = catalogSource(raw);
  if (!song) return null;
  // Resolve without cookies or a SoundCloud sharing token. Only publish metadata
  // returned by the public provider, never the saving account's track record.
  const endpoint =
    song.provider === "TikTok"
      ? "https://www.tikwm.com/api/?url="
      : "https://soundcloud.com/oembed?format=json&url=";
  const response = await fetch(endpoint + encodeURIComponent(song.url), {
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (song.provider === "SoundCloud") {
    if (!data.title || !data.author_name) return null;
    return {
      source: song.url,
      provider: song.provider,
      title: String(data.title).replace(/ by [^\n]+$/, ""),
      artist: String(data.author_name),
    };
  }
  const video = data.data,
    music = video?.music_info;
  if (
    data.code !== 0 ||
    !/^\d+$/.test(String(video?.id)) ||
    !/^[\w.-]+$/.test(video?.author?.unique_id ?? "") ||
    !music?.title
  )
    return null;
  return {
    source: "https://www.tiktok.com/@" + video.author.unique_id + "/video/" + video.id,
    provider: song.provider,
    title: music.title,
    artist: music.author || video.author.nickname || "",
  };
}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

const catalogOrigin = "https://tiksong.lovable.app";
const limitedScope = "library-and-public-playlists";

async function managedCatalog(words: string[], offset: number, token: string) {
  const url = new URL("/api/music/search", catalogOrigin);
  url.searchParams.set("q", words.join(" "));
  url.searchParams.set("offset", String(offset));
  try {
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (!response.headers.get("content-type")?.includes("application/json")) return null;
    if (response.status === 401) return json({ error: "Sign in to search" }, 401);
    if (response.status === 403 || response.status === 429)
      return json({ error: "Catalog unavailable" }, response.status);
    if (!response.ok) return null;
    const page = await response.json();
    if (!Array.isArray(page?.songs) || page.songs.length > 20 ||
        (page.next !== null && (!Number.isSafeInteger(page.next) || page.next <= offset))) return null;
    const songs: Hit[] = [];
    for (const hit of page.songs) {
      if (typeof hit?.source !== "string" || typeof hit.title !== "string" || typeof hit.artist !== "string")
        return null;
      const source = catalogSource(hit.source);
      if (!source || hit.provider !== source.provider) return null;
      songs.push({ source: source.url, provider: source.provider, title: hit.title, artist: hit.artist });
    }
    return json({ songs, next: page.next, ...(page.scope === limitedScope && { scope: limitedScope }) });
  } catch {
    return null;
  }
}

export async function searchImports(request: Request) {
  if (request.method !== "GET") return json({ error: "Use GET" }, 405);
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to search" }, 401);
  const limited = !process.env["SUPABASE_SERVICE_ROLE_KEY"];
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (limited && (!url || !key || key.startsWith("sb_secret_")))
    return json({ error: "Catalog unavailable" }, 503);
  const db = limited ? createClient<Database>(url!, key!, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) : supabaseAdmin;
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Sign in to search" }, 401);
  const status = await db.rpc("is_banned", { _user_id: auth.user.id });
  if (status.error || status.data !== false)
    return json({ error: "Catalog unavailable" }, status.data === true ? 403 : 503);
  const params = new URL(request.url).searchParams;
  const words = (params.get("q") || "")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, " ")
    .trim()
    .slice(0, 100)
    .split(/\s+/)
    .slice(0, 8);
  const offset = Number(params.get("offset") || 0);
  if (words.join("").length < 2 || !Number.isSafeInteger(offset) || offset < 0)
    return json({ songs: [], next: null });
  if (limited && new URL(request.url).origin !== catalogOrigin) {
    const shared = await managedCatalog(words, offset, token);
    if (shared) return shared;
  }
  const size = 20;
  let query = db.from("tracks").select("source_url").eq("removed", false);
  for (const word of words)
    query = query.or(
      "title.ilike.*" + word + "*,artist.ilike.*" + word + "*,creator.ilike.*" + word + "*",
    );
  const { data, error } = await query.order("id").range(offset, offset + size);
  if (error) return json({ error: "Catalog unavailable" }, 503);
  const sources = [
    ...new Set(
      (data || [])
        .slice(0, size)
        .map((r) => catalogSource(r.source_url)?.url)
        .filter((url): url is string => !!url),
    ),
  ];
  const songs = new Map<string, Hit>();
  for (let i = 0; i < sources.length; i += 8) {
    const hits = await Promise.all(
      sources.slice(i, i + 8).map((url) => publicSound(url).catch(() => null)),
    );
    for (const hit of hits) if (hit) songs.set(hit.source, hit);
  }
  return json({
    songs: [...songs.values()],
    next: data && data.length > size ? offset + size : null,
    ...(limited && { scope: limitedScope }),
  });
}
