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
  function refresh() {
    const nav = legacyTabs();
    if (!nav) { signedIn = false; return; }
    const path = location.pathname.replace(/\/$/, "") || "/";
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
      relabel(intro, "Paste a TikTok or SoundCloud link. The sound is saved to your Song playlist.",
        "Paste a TikTok or SoundCloud link. The sound is saved to your Saved playlist.");
      const main = intro?.closest(".mx-auto.min-h-screen");
      for (const action of main?.querySelectorAll('button, [role="status"], a[href="/"], .space-y-3 > p') ?? []) {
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
  return { refresh, dispose: () => document.removeEventListener("click", openSaved, true) };
}
