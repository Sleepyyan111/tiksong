import { applyCoverColor } from "../lib/cover-color";
import { adaptHostedMediaArtwork } from "../lib/media-artwork";
import { attachMobileActions } from "./hosted-library";
import { adaptHostedAudio } from "./hosted-audio";
import { installSharedImports } from "./shared-import";
import { installBackgroundPlayback } from "./background-playback";

// Installed apps can open an older hosted library. Use its visible mini-player
// until that deployment supplies artwork tokens through PlayerProvider itself.
function enhanceHostedPlayer() {
  const root = document.documentElement;
  if (
    location.origin !== "https://tiksong.lovable.app" ||
    root.matches("[data-device-library], [data-native-login]") ||
    root.dataset["tiksongTheme"] ||
    document.getElementById("tiksong-online-theme")
  )
    return;
  const style = document.createElement("style");
  style.id = "tiksong-online-theme";
  style.textContent = `
    html[data-match-cover] { --primary:var(--cover-light,#32363d)!important; --primary-foreground:var(--cover-light-ink,#fff)!important; }
    html.dark[data-match-cover] { --primary:var(--cover-dark,#e1e5eb)!important; --primary-foreground:var(--cover-dark-ink,#181a20)!important; }
    html.dark { --background:#191a1d; --card:#232428; --secondary:#28292e; }
    html[data-match-cover] [aria-hidden="false"] button.rounded-full:is([aria-label="Play"],[aria-label="Pause"]) { background-color:var(--primary); color:var(--primary-foreground); }
  `;
  document.head.append(style);
  const restoreMediaSession = adaptHostedMediaArtwork();
  const restoreAudio = adaptHostedAudio();
  let artwork: string | undefined;
  let release: (() => void) | undefined;
  function refresh() {
    if (root.dataset["tiksongTheme"]) {
      observer.disconnect();
      restoreMediaSession?.();
      restoreAudio();
      document.removeEventListener("click", afterClick);
      window.removeEventListener("storage", refresh);
      release?.();
      style.remove();
      return;
    }
    let accent = "cover";
    try {
      accent = JSON.parse(localStorage.getItem("tm-settings") || "{}").accent ?? "cover";
    } catch {}
    root.toggleAttribute("data-match-cover", accent === "cover");
    const fullCover = document.querySelector<HTMLImageElement>(
      '.fixed.inset-0[aria-hidden="false"] .aspect-square img',
    );
    const miniCover = document.querySelector<HTMLImageElement>(
      '.fixed.inset-x-0.z-30:has(button[aria-label="Next"]) img',
    );
    const url = fullCover?.src ?? miniCover?.src;
    const mini = document.querySelector('.fixed.inset-x-0.z-30:has(button[aria-label="Next"])');
    const title = mini?.querySelector(".type-song")?.textContent;
    if (title) window.tikSongMusic?.details(title, mini?.querySelector(".type-meta")?.textContent ?? "", url);
    if (url !== artwork) {
      release?.();
      artwork = url;
      release = applyCoverColor(url);
    }
  }
  function afterClick() {
    queueMicrotask(refresh);
  }
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (m) =>
          m.type === "attributes" ||
          Array.from(m.addedNodes).some((n) => n.nodeType === 1) ||
          Array.from(m.removedNodes).some((n) => n.nodeType === 1),
      )
    )
      refresh();
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src", "data-tiksong-theme"],
  });
  document.addEventListener("click", afterClick);
  window.addEventListener("storage", refresh);
  refresh();
}

const showShares = installSharedImports();
installBackgroundPlayback();
function mountLibrary() {
  // The host sends server-rendered routes. Let React claim the markup before
  // inserting native controls or dispatching input into a controlled form.
  const control = document.querySelector("h1") ?? document.querySelector("nav a, form input, main button, .fixed button");
  if (!control || !Object.keys(control).some(key => key.startsWith("__reactFiber$"))) {
    window.setTimeout(mountLibrary, 100);
    return;
  }
  enhanceHostedPlayer();
  attachMobileActions();
  showShares?.();
}
if (location.origin === "https://tiksong.lovable.app" &&
    !document.documentElement.matches("[data-native-login], [data-device-library]")) mountLibrary();
