// Recognises common TikTok link formats (full video URLs, vm./vt. short links, m. links).
const PATTERNS = [
  /^https?:\/\/(www\.|m\.)?tiktok\.com\/@[\w.-]+\/(video|photo)\/\d+/i,
  /^https?:\/\/(vm|vt)\.tiktok\.com\/[\w-]+\/?/i,
  /^https?:\/\/(www\.)?tiktok\.com\/t\/[\w-]+\/?/i,
  /^https?:\/\/m\.tiktok\.com\/v\/\d+/i,
];

export function extractTikTokUrl(input: string): string | null {
  const match = input.match(/https?:\/\/[^\s]+/);
  if (!match) return null;
  const url = match[0].replace(/[),.]+$/, "");
  return PATTERNS.some((p) => p.test(url)) ? url : null;
}

/** Returns a SoundCloud track link found in the text, normalised to https without tracking params. */
export function extractSoundCloudUrl(input: string): string | null {
  for (const [raw] of input.matchAll(/https?:\/\/[^\s<>"’”]+/gi)) {
    try {
      const link = new URL(raw.replace(/[),.!\]]+$/, ""));
      if (link.username || link.password || link.port || link.searchParams.has("secret_token"))
        continue;
      const path = link.pathname.replace(/\/+$/, "");
      if (link.hostname === "on.soundcloud.com" && /^\/[\w-]+$/.test(path))
        return "https://on.soundcloud.com" + path;
      if (
        /^(?:www\.|m\.)?soundcloud\.com$/.test(link.hostname) &&
        /^\/[\w-]+\/[\w-]+$/.test(path) &&
        !/^\/(?:search|discover|you|stations|sets|charts|tags)\//i.test(path) &&
        !/\/sets$/i.test(path)
      )
        return "https://soundcloud.com" + path;
    } catch {
      /* Ignore unrelated malformed links in shared text. */
    }
  }
  return null;
}

export function extractSpotifyUrl(input: string): string | null {
  const uri = input.trim().match(/^spotify:track:([a-zA-Z0-9]{22})$/);
  if (uri) return "https://open.spotify.com/track/" + uri[1];
  for (const [raw] of input.matchAll(/https?:\/\/[^\s<>"’”]+/gi)) {
    try {
      const link = new URL(raw.replace(/[),.!\]]+$/, ""));
      if (link.username || link.password || link.port) continue;
      if (link.hostname === "spotify.link" && /^\/[\w-]+\/?$/.test(link.pathname))
        return "https://spotify.link" + link.pathname.replace(/\/$/, "");
      const track = link.pathname.match(
        /^\/(?:intl-[a-z]{2,3}\/)?(?:embed\/)?track\/([a-z0-9]{22})\/?$/i,
      );
      if (link.hostname === "open.spotify.com" && track)
        return "https://open.spotify.com/track/" + track[1];
    } catch {
      /* A share can contain unrelated text before the actual track. */
    }
  }
  return null;
}

export function formatTime(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
