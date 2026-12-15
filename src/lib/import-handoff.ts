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
