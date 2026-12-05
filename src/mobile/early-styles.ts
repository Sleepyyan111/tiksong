import interfaceCSS from "./interface.css?raw";

function installStyles() {
  if (!document.head) return false;
  if (!document.getElementById("tiksong-mobile-interface")) {
    const style = document.createElement("style");
    style.id = "tiksong-mobile-interface";
    style.textContent = interfaceCSS;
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
