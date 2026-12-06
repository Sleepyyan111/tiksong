import { animateRoute } from "../lib/route-motion";

// Installed apps can still receive the older five-tab library from the host.
// Navigate with its router links so opening Saved never restarts the player.
function relabel(element: Element | null, oldText: string, text: string) {
  for (const node of element?.childNodes ?? []) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === oldText)
      node.textContent = node.textContent.replace(oldText, text);
  }
}

export function legacyTabs() {
  return document.querySelector<HTMLElement>('nav.glass:has(a[href="/downloads"]):has(a[href="/"])');
}

function tab(nav: HTMLElement, path: string) {
  return nav.querySelector<HTMLAnchorElement>(`a[href="${path}"], a[href="${path}/"]`);
}

export function openHostedTab(event: MouseEvent | React.MouseEvent, path: string) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const nav = legacyTabs();
  const target = nav && tab(nav, path);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  target.click();
}

export function bindPlaylistNavigation() {
  let signedIn = false;
  let previousPath: string | null = null;
  let motion: Animation | undefined;
  let submittedForm: HTMLInputElement | null = null;
  function refresh() {
    const nav = legacyTabs();
    if (!nav) { signedIn = false; previousPath = null; return; }
    const path = location.pathname.replace(/\/$/, "") || "/";
    if (previousPath && previousPath !== path) {
      motion?.cancel();
      motion = animateRoute(document.querySelector(".mx-auto.min-h-screen.max-w-xl"), previousPath, path);
    }
    previousPath = path;
    const song = tab(nav, "/playlists");
    if (!song) return;
    nav.dataset["playlistTabs"] = "";
    const active = path === "/" || path === "/downloads" || path === "/playlists" || path.startsWith("/playlists/");
    nav.toggleAttribute("data-song-active", active);
    if (active) song.setAttribute("aria-current", "page");
    else song.removeAttribute("aria-current");
    relabel(song, "Playlists", "Song");
    if (!signedIn) {
      signedIn = true;
      if (path === "/") { song.click(); return; }
    }
    if (path === "/playlists") {
      const card = document.querySelector('a[href="/playlists/all"]');
      card?.classList.add("saved-feature");
      const header = document.querySelector<HTMLElement>("header:has(h1)");
      const field = document.querySelector<HTMLInputElement>('input[placeholder="New playlist name"]');
      if (field?.parentElement && header && !header.querySelector(".playlist-compose")) {
        const form = field.parentElement;
        form.id = "playlist-create";
        const button = document.createElement("button");
        button.className = "playlist-compose";
        button.setAttribute("aria-controls", form.id);
        const toggle = (open: boolean) => {
          form.hidden = !open;
          button.textContent = open ? "Cancel" : "New playlist";
          button.setAttribute("aria-expanded", String(open));
          if (open) field.focus();
        };
        toggle(false);
        button.onclick = () => toggle(form.hidden);
        form.addEventListener("click", event => {
          if (field.value.trim() && (event.target as Element).closest("button")) submittedForm = field;
        });
        form.addEventListener("keydown", event => {
          if (event.key === "Enter" && field.value.trim()) submittedForm = field;
          if (event.key === "Escape") { toggle(false); button.focus(); }
        });
        field.setAttribute("aria-label", "New playlist name");
        header.append(button);
      }
      if (submittedForm && (!submittedForm.isConnected || !submittedForm.value)) {
        if (submittedForm === field && !field.parentElement?.hidden) header?.querySelector<HTMLButtonElement>(".playlist-compose")?.click();
        submittedForm = null;
      }
      for (const meta of card?.parentElement?.querySelectorAll("a .type-meta") ?? []) {
        const count = meta.textContent?.match(/^(\d+) tracks?\b/)?.[1];
        const suffix = meta.lastChild;
        if (!count || suffix?.nodeType !== Node.TEXT_NODE || !suffix.textContent) continue;
        const label = suffix.textContent.replace(/\btracks?\b/, count === "1" ? "track" : "tracks");
        if (suffix.textContent !== label) suffix.textContent = label;
      }
      relabel(document.querySelector('a[href="/playlists/all"] .type-song'), "All songs", "Saved");
      for (const heading of document.querySelectorAll("section > h2.type-section"))
        relabel(heading, "Saved", "Bookmarked playlists");
      relabel(document.querySelector(".py-16 .type-section"), "No playlists yet", "No custom playlists yet");
    } else if (path === "/" || path === "/playlists/all") {
      relabel(document.querySelector("h1"), path === "/" ? "Song" : "All songs", "Saved");
      const search = document.querySelector<HTMLInputElement>('input[placeholder="Search Song"]');
      if (search) { search.placeholder = "Search Saved"; search.setAttribute("aria-label", "Search Saved"); }
      relabel(document.querySelector(".py-16 .type-section"), "Your Song playlist is empty", "Your Saved playlist is empty");
    } else if (path === "/import") {
      const intro = document.querySelector("h1 + p");
      intro?.parentElement?.classList.add("import-page");
      const formats = intro?.parentElement?.querySelector<HTMLElement>(".mt-10.type-meta");
      if (formats?.querySelector(".type-caption")?.textContent === "Works with") formats.hidden = true;
      relabel(intro, "Paste a TikTok or SoundCloud link. The sound is saved to your Song playlist.",
        "Preview a TikTok or SoundCloud link, then add its sound to Saved.");
      const main = intro?.closest(".mx-auto.min-h-screen");
      for (const action of main?.querySelectorAll('button, [role="status"], a[href="/"], .space-y-3 > p') ?? []) {
        if (action.tagName === "BUTTON") relabel(action, "Import", "Preview sound");
        relabel(action, "Add to Song", "Add to Saved");
        relabel(action, "Added to Song", "Added to Saved");
        relabel(action, "Open Song", "Open Saved");
        relabel(action, "This sound is already in your Song playlist.", "This sound is already in your Saved playlist.");
      }
    }
  }
  const openSaved = (event: MouseEvent) => {
    if (!["/playlists", "/playlists/"].includes(location.pathname) || !(event.target instanceof Element)) return;
    if (event.target.closest('a[href="/playlists/all"]')) openHostedTab(event, "/");
  };
  document.addEventListener("click", openSaved, true);
  return { refresh, dispose: () => { motion?.cancel(); document.removeEventListener("click", openSaved, true); } };
}
