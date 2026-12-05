import { afterEach, expect, it, vi } from "vitest";
import { bindPlaylistNavigation } from "../mobile/playlist-navigation";

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

it("opens the hosted Saved library through the existing router and preserves user playlist names", () => {
  history.replaceState(null, "", "/playlists");
  document.body.innerHTML = `
    <nav class="glass"><a href="/">Song</a><a href="/playlists">Playlists</a><a href="/downloads">Downloads</a></nav>
    <a href="/playlists/all"><span class="type-song">All songs</span></a>
    <a href="/playlists/custom"><span class="type-song">All songs</span></a>
    <section><h2 class="type-section">Saved</h2></section>`;
  const nav = document.querySelector("nav")!;
  const playlistTab = nav.querySelector('a[href="/playlists"]')!;
  const goToLibrary = vi.spyOn(nav.querySelector("a")!, "click").mockImplementation(() => {});
  const binding = bindPlaylistNavigation();
  try {
    binding.refresh();
    binding.refresh();
    expect(nav.hasAttribute("data-playlist-tabs")).toBe(true);
    expect(playlistTab.textContent).toBe("Song");
    expect(playlistTab.getAttribute("aria-current")).toBe("page");
    expect(document.querySelector("h2")?.textContent).toBe("Bookmarked playlists");
    expect(document.querySelector('a[href="/playlists/custom"]')?.textContent).toBe("All songs");
    const saved = document.querySelector<HTMLAnchorElement>('a[href="/playlists/all"]')!;
    expect(saved.textContent).toBe("Saved");
    saved.click();
    expect(goToLibrary).toHaveBeenCalledOnce();
    history.replaceState(null, "", "/import");
    binding.refresh();
    expect(playlistTab.hasAttribute("aria-current")).toBe(false);
  } finally { binding.dispose(); }
});

it("leaves a host already using the new navigation in charge of its links", () => {
  document.body.innerHTML = '<nav class="glass"><a href="/playlists">Song</a></nav>';
  const link = document.querySelector("a")!;
  const goToPlaylists = vi.spyOn(link, "click").mockImplementation(() => {});
  const binding = bindPlaylistNavigation();
  try {
    binding.refresh();
    expect(document.querySelector("[data-playlist-tabs]")).toBeNull();
    expect(goToPlaylists).not.toHaveBeenCalled();
  } finally { binding.dispose(); }
});
