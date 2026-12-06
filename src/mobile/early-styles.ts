import interfaceCSS from "./interface.css?raw";
import libraryCSS from "../components/library-surfaces.css?raw";
import swipeCSS from "../components/cover-swipe.css?raw";
import songGlassCSS from "../components/song-glass.css?raw";

function installStyles() {
  if (!document.head) return false;
  if (!document.getElementById("tiksong-mobile-interface")) {
    const style = document.createElement("style");
    style.id = "tiksong-mobile-interface";
    style.textContent = [interfaceCSS, swipeCSS, songGlassCSS, libraryCSS].join("\n");
    document.head.append(style);
  }
  return true;
}

if (location.origin === "https://tiksong.lovable.app" && !installStyles()) {
  const observer = new MutationObserver(() => {
    if (installStyles()) observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true });
}
