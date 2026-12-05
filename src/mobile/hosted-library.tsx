import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { altStoreLink, assetURL } from "./releases";
import { useReleaseUpdate } from "./use-release-update";
import { bindCoverSwipe } from "../lib/cover-swipe";

const downloads = "app.tiksong.player://downloads";
function MobileActions() {
  useEffect(() => bindCoverSwipe(document.body, (direction, player) => {
    // The deployed player's Previous button restarts after three seconds.
    // Rewind with its existing seek control so swiping right always steps back.
    if (direction === -1) {
      player.querySelector('[role="slider"]')?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }),
      );
    }
    player.querySelector<HTMLButtonElement>(direction === 1 ? 'button[aria-label="Next"]' : 'button[aria-label="Previous"]')?.click();
  }), []);
  const update = useReleaseUpdate();
  const [online, setOnline] = useState(navigator.onLine);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let anchor: HTMLElement | null = null;
    const refresh = () => {
      const path = location.pathname;
      const heading =
        path === "/auth"
          ? document.querySelector("form")
          : ["/settings", "/downloads"].includes(path)
            ? document.querySelector("h1")
            : null;
      if (heading && heading.nextElementSibling === anchor && anchor) return;
      if (!heading && !anchor) return;
      anchor?.remove();
      anchor = heading ? document.createElement("div") : null;
      if (anchor) heading!.after(anchor);
      setSlot(anchor);
    };
    const network = () => setOnline(navigator.onLine);
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, { childList: true, subtree: true });
    refresh();
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    return () => {
      observer.disconnect();
      anchor?.remove();
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
    };
  }, []);
  return (
    <>
      {slot &&
        createPortal(
          <a href={downloads} style={{ display: "inline-block", padding: "12px 0", fontSize: 14 }}>
            Saved music on this device
          </a>,
          slot,
        )}
      {(!online || update.version) && (
        <aside
          aria-label={online ? "App update" : "Offline library"}
          style={{
            position: "fixed",
            zIndex: 90,
            top: 8,
            left: "50%",
            transform: "translateX(-50%)",
            width: "max-content",
            maxWidth: "94%",
            background: "#242529",
            color: "white",
            borderRadius: 12,
            padding: "12px 16px",
            font: "14px system-ui",
          }}
        >
          {online ? (
            <>
              TikSong {update.version} available ·{" "}
              <a
                style={{ textDecoration: "underline" }}
                href={
                  update.platform === "ios" ? altStoreLink : assetURL(update.version!, "android")
                }
              >
                Update
              </a>
            </>
          ) : (
            <a href={downloads}>Offline · Open saved music</a>
          )}
        </aside>
      )}
    </>
  );
}

export function attachMobileActions() {
  if (
    location.origin !== "https://tiksong.lovable.app" ||
    document.documentElement.matches("[data-native-login], [data-device-library]") ||
    document.querySelector("#session, #tiksong-mobile-actions")
  )
    return;
  const root = document.createElement("div");
  root.id = "tiksong-mobile-actions";
  document.body.append(root);
  createRoot(root).render(<MobileActions />);
}
