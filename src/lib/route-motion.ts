import { useLayoutEffect, useRef } from "react";

function routePosition(path: string) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return [0, 1] as const; // Saved in the older hosted library
  const tab = parts[0] === "import" ? 1 : ["profile", "settings", "history"].includes(parts[0]!) ? 2 : 0;
  const detail = parts.length > 1 || ["settings", "history", "downloads"].includes(parts[0]!);
  return [tab, detail ? 1 : 0] as const;
}

export function animateRoute(element: HTMLElement | null, from: string, to: string) {
  if (!element?.animate || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [oldTab, oldDepth] = routePosition(from);
  const [tab, depth] = routePosition(to);
  const direction = Math.sign(tab - oldTab || depth - oldDepth || 1);
  const distance = tab === oldTab ? 28 : 18;
  return element.animate([
    { opacity: 0.35, transform: `translateX(${direction * distance}px)` },
    { opacity: 1, transform: "translateX(0)" },
  ], { duration: tab === oldTab ? 235 : 180, easing: "cubic-bezier(.2,.8,.2,1)" });
}

export function useRouteMotion(path: string) {
  const panel = useRef<HTMLDivElement>(null);
  const previous = useRef(path);
  useLayoutEffect(() => {
    const motion = animateRoute(panel.current, previous.current, path);
    previous.current = path;
    return () => motion?.cancel();
  }, [path]);
  return panel;
}
