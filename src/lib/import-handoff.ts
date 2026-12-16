// Only a public SoundCloud track may be carried from Nova through web sign-in.
export function importHandoff(search: Record<string, unknown>): { url?: string } {
  const raw = search["url"];
  if (typeof raw !== "string" || raw.length > 2000) return {};
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return {};
    const path = url.pathname.replace(/\/$/, "");
    if (url.hostname === "on.soundcloud.com" && /^\/[\w-]+$/.test(path))
      return { url: url.origin + path };
    if (url.hostname === "soundcloud.com" && /^\/[\w-]+\/[\w-]+$/.test(path) &&
        !/^\/(search|discover|you|stations|sets|charts|tags)\//i.test(path) && !/\/sets$/i.test(path))
      return { url: url.origin + path };
  } catch { /* An ordinary visit to Import starts with an empty field. */ }
  return {};
}

/** In-browser discovery can also pass a public TikTok recording into Import. */
export function browserImportHandoff(search: Record<string, unknown>): { url?: string } {
  const sc = importHandoff(search);
  if (sc.url) return sc;
  const raw = search["url"];
  if (typeof raw !== "string" || raw.length > 2000) return {};
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return {};
    const path = url.pathname.replace(/\/$/, "");
    if ((/^(?:www\.|m\.)?tiktok\.com$/.test(url.hostname) && /^\/(?:@[\w.-]+\/(?:video|photo)\/\d+|t\/[\w-]+)$/.test(path)) ||
        (/^v[mt]\.tiktok\.com$/.test(url.hostname) && /^\/[\w-]+$/.test(path)) ||
        (url.hostname === "m.tiktok.com" && /^\/v\/\d+$/.test(path))) return { url: url.href };
  } catch { /* Leave an unrelated return destination out of the sign-in flow. */ }
  return {};
}
