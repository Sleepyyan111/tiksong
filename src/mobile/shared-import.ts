import { extractTikTokUrl } from "../lib/tiktok-url";

const key = "tiksong-shared-imports-v1";
declare global {
  interface Window {
    tikSongReceiveShares?: (links: string[]) => boolean;
    tikSongFinishShare?: (url: string) => void;
  }
}

export function mergeSharedLinks(existing: string[], incoming: string[]) {
  const links = new Set(existing);
  for (const text of incoming) {
    if (typeof text !== "string") continue;
    const url = extractTikTokUrl(text.replace(/^https?:\/\//i, "https://"));
    if (url) {
      const parsed = new URL(url);
      links.add("https://" + parsed.hostname + parsed.pathname.replace(/\/$/, ""));
    }
  }
  return [...links];
}

function setLink(input: HTMLInputElement, value: string) {
  // The installed app may load a previous release of the React import form.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function installSharedImports() {
  if (location.origin !== "https://tiksong.lovable.app" || window.tikSongReceiveShares ||
      document.documentElement.hasAttribute("data-native-login")) return;
  const device = document.documentElement.hasAttribute("data-device-library");
  let links: string[] = [];
  function read() {
    const stored: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(stored) ? mergeSharedLinks([], stored) : [];
  }
  try { links = read(); } catch { /* Native storage retains a share until this store can accept it. */ }
  let autoOpen = true;
  let ready = false;
  let applied: string | undefined;
  let frame = 0;
  let notice: HTMLElement | null = null;
  let label: HTMLElement, detail: HTMLElement, action: HTMLButtonElement, dismiss: HTMLButtonElement;
  const input = () => document.querySelector<HTMLInputElement>('input[placeholder="TikTok or SoundCloud link"],input[aria-label="TikTok or SoundCloud link"]');
  const importTab = () => document.querySelector<HTMLAnchorElement>('nav a[href="/import"]');
  function forget(url: string) {
    try {
      const remaining = read().filter(item => item !== url);
      localStorage.setItem(key, JSON.stringify(remaining));
      links = remaining;
    } catch { return; }
    window.tikSongFinishShare?.(url);
    applied = undefined;
    autoOpen = false;
    schedule();
  }
  function review() {
    if (!links[0]) return;
    if (device) { if (navigator.onLine) document.querySelector<HTMLAnchorElement>('a[aria-label="Online library"]')?.click(); return; }
    autoFill = true;
    if (location.pathname !== "/import") { autoOpen = true; importTab()?.click(); return; }
    const field = input();
    if (field && !field.disabled) {
      setLink(field, links[0]);
      applied = links[0];
      field.scrollIntoView({ block: "nearest" });
    }
    schedule();
  }
  function createNotice() {
    const box = document.createElement("aside");
    box.className = "shared-import-notice";
    box.setAttribute("aria-label", "Shared links");
    const text = document.createElement("div");
    label = document.createElement("strong");
    detail = document.createElement("p");
    detail.setAttribute("aria-live", "polite");
    text.append(label, detail);
    action = document.createElement("button");
    action.type = "button";
    action.onclick = review;
    dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "×";
    dismiss.setAttribute("aria-label", "Dismiss shared link");
    dismiss.onclick = () => {
      const field = input();
      if (field && field.value === links[0] && !field.disabled) setLink(field, "");
      if (links[0]) forget(links[0]);
    };
    box.append(text, action, dismiss);
    return box;
  }
  function refresh() {
    frame = 0;
    const url = links[0];
    if (!url) { notice?.remove(); notice = null; observer.disconnect(); return; }
    const heading = document.querySelector("h1");
    if (!heading) return;
    const nav = importTab();
    const onImport = !device && location.pathname === "/import";
    const field = onImport ? input() : null;
    if (!device && nav && autoOpen) {
      autoOpen = false;
      document.querySelector<HTMLButtonElement>('.fixed.inset-0[aria-hidden="false"] button[aria-label="Close"]')?.click();
      if (!onImport) { nav.click(); return; }
    }
    if (field && !field.disabled && !field.value && !applied && autoFill) {
      setLink(field, url);
      applied = url;
      autoOpen = false;
    }
    if (onImport && applied === url && field?.value === url) {
      const page = heading.parentElement;
      const result = Array.from(page?.querySelectorAll('[role="status"], .space-y-3 > p') ?? [])
        .some(el => /^(added to (song|saved)|this sound is already in your (song|saved) playlist\.?)$/i.test(el.textContent?.trim() || ""));
      if (result) { autoFill = false; forget(url); return; }
    }
    if (!notice) notice = createNotice();
    const anchor = (onImport && field?.closest("form")) || null;
    if (anchor) { if (anchor.previousElementSibling !== notice) anchor.before(notice); }
    else if (heading.closest("header")) {
      const header = heading.closest("header")!;
      if (header.previousElementSibling !== notice) header.before(notice);
    } else {
      const after = heading.closest(".library-heading") || heading.parentElement?.querySelector("h1 + p") || heading;
      if (after.nextElementSibling !== notice) after.after(notice);
    }
    const ready = field?.value === url;
    const title = links.length === 1 ? "Shared from TikTok" : links.length + " shared links";
    const hint = device && !navigator.onLine ? "Link kept on this device. Reconnect to import." :
      !device && !nav && !onImport ? "Sign in to import your shared link." :
      ready ? "Ready to preview." : url.replace(/^https:\/\//, "");
    if (label.textContent !== title) label.textContent = title;
    if (detail.textContent !== hint) detail.textContent = hint;
    action.hidden = !!ready || (!device && !nav && !onImport) || (device && !navigator.onLine);
    action.disabled = !!field?.disabled;
    const next = onImport ? "Use link" : "Review";
    if (action.textContent !== next) action.textContent = next;
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(refresh); }
  const observer = new MutationObserver(schedule);
  let autoFill = true;
  function watch() {
    if (links.length) observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    schedule();
  }
  window.tikSongReceiveShares = incoming => {
    try {
      const stored = read();
      links = mergeSharedLinks(stored, incoming);
      localStorage.setItem(key, JSON.stringify(links));
      if (!stored.length) { autoOpen = true; autoFill = true; applied = undefined; }
      if (ready) watch();
      return true;
    } catch { return false; }
  };
  document.addEventListener("input", () => { if (links.length) schedule(); });
  window.addEventListener("online", schedule);
  window.addEventListener("offline", schedule);
  return () => { ready = true; watch(); };
}
