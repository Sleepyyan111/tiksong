export type SkipDirection = 1 | -1;

const openPlayer = '.fixed.inset-0[aria-hidden="false"]';
const easing = "cubic-bezier(.2,.8,.2,1)";

export function swipeDirection(
  dx: number,
  dy: number,
  width: number,
  elapsed: number,
): SkipDirection | null {
  const distance = Math.abs(dx);
  if (distance < Math.abs(dy) * 1.35) return null;
  const threshold = Math.min(88, Math.max(48, width * 0.24));
  const flick = distance >= 28 && distance / Math.max(1, elapsed) >= 0.55;
  return distance >= threshold || flick ? (dx < 0 ? 1 : -1) : null;
}

function trackKey(player: HTMLElement, art: HTMLElement) {
  // Older hosted players expose the artwork and credits without a track ID.
  return (
    player.dataset["trackId"] ??
    JSON.stringify([
      art.querySelector("img")?.getAttribute("src"),
      art.parentElement?.nextElementSibling?.textContent,
    ])
  );
}

interface Drag {
  id: number;
  x: number;
  y: number;
  start: number;
  width: number;
  offset: number;
  horizontal: boolean;
  player: HTMLElement;
  stage: HTMLElement;
  art: HTMLElement;
  key: string;
}

/** Drive the artwork separately from audio. The player's own transport chooses the song. */
export function bindCoverSwipe(
  root: HTMLElement,
  skip: (direction: SkipDirection, player: HTMLElement) => void,
) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const events = new AbortController();
  const options = { signal: events.signal };
  let drag: Drag | undefined;
  let frame = 0;
  let echo: HTMLElement | undefined;
  const animations = new Set<Animation>();
  let selecting = false;

  function clearMotion() {
    cancelAnimationFrame(frame);
    for (const animation of animations) animation.cancel();
    animations.clear();
    echo?.remove();
    echo = undefined;
  }

  function animate(element: HTMLElement, keyframes: Keyframe[], duration: number) {
    const animation = element.animate(keyframes, { duration, easing });
    animations.add(animation);
    animation.addEventListener("finish", () => animations.delete(animation), { once: true });
    return animation;
  }

  function release(gesture: Drag) {
    drag = undefined;
    delete gesture.stage.dataset["coverDrag"];
    if (gesture.stage.hasPointerCapture(gesture.id))
      gesture.stage.releasePointerCapture(gesture.id);
  }

  function settle(art: HTMLElement, offset: number) {
    art.style.removeProperty("translate");
    if (offset && !motion.matches && art.isConnected)
      animate(art, [{ translate: offset + "px" }, { translate: "0px" }], 170);
  }

  function cancelDrag() {
    if (!drag) return;
    const gesture = drag;
    release(gesture);
    settle(gesture.art, gesture.offset);
  }

  function transition(
    player: HTMLElement,
    art: HTMLElement,
    direction: SkipDirection,
    offset: number,
  ) {
    clearMotion();
    if (motion.matches) {
      art.style.removeProperty("translate");
      return;
    }
    const stage = art.parentElement!;
    const key = trackKey(player, art);
    const box = art.getBoundingClientRect();
    const bounds = stage.getBoundingClientRect();
    const travel = box.width + 16;
    const copy = art.cloneNode(true) as HTMLElement;
    copy.classList.remove("aspect-square", "player-track-art");
    copy.classList.add("cover-swipe-echo");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    Object.assign(copy.style, {
      width: box.width + "px",
      height: box.height + "px",
      left: box.left - bounds.left + "px",
      top: box.top - bounds.top + "px",
      translate: "none",
      scale: "1",
    });
    stage.append(copy);
    echo = copy;
    art.style.removeProperty("translate");

    // Let React commit the actual selection (including shuffle) before animating it.
    frame = requestAnimationFrame(() => {
      const incoming = stage.querySelector<HTMLElement>(".aspect-square");
      if (
        !incoming ||
        !stage.isConnected ||
        !player.matches(openPlayer) ||
        motion.matches ||
        trackKey(player, incoming) === key
      ) {
        clearMotion();
        if (incoming === art) settle(art, offset);
        return;
      }
      const remaining = direction * travel + offset;
      const outgoing = animate(
        copy,
        [
          { translate: "0px", opacity: 1 },
          { translate: -remaining + "px", opacity: 0.35 },
        ],
        230,
      );
      outgoing.onfinish = () => {
        copy.remove();
        if (echo === copy) echo = undefined;
      };
      animate(
        incoming,
        [
          { translate: remaining + "px", opacity: 0.55 },
          { translate: "0px", opacity: 1 },
        ],
        230,
      );
      const credits = stage.nextElementSibling;
      if (credits instanceof HTMLElement)
        animate(
          credits,
          [
            { translate: direction * 12 + "px", opacity: 0.45 },
            { translate: "0px", opacity: 1 },
          ],
          210,
        );
    });
  }

  function playerFor(target: EventTarget | null) {
    const player = target instanceof Element ? target.closest<HTMLElement>(openPlayer) : null;
    // A hosted deployment of the new React player already owns its gestures.
    if (!player || (player !== root && player.hasAttribute("data-cover-player"))) return null;
    return player;
  }

  root.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) {
        cancelDrag();
        return;
      }
      const player = playerFor(event.target);
      const art =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(".aspect-square")
          : null;
      if (!player || !art || event.button !== 0 || player.dataset["coverPlayer"] === "unavailable")
        return;
      cancelDrag();
      clearMotion();
      const stage = art.parentElement!;
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        start: event.timeStamp,
        width: art.offsetWidth,
        offset: 0,
        horizontal: false,
        player,
        stage,
        art,
        key: trackKey(player, art),
      };
      stage.setPointerCapture(event.pointerId);
    },
    options,
  );

  root.addEventListener(
    "pointermove",
    (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x,
        dy = event.clientY - drag.y;
      if (!drag.horizontal) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) <= Math.abs(dy)) {
          cancelDrag();
          return;
        }
        drag.horizontal = true;
      }
      if (!motion.matches) {
        drag.offset = Math.max(-drag.width * 0.86, Math.min(drag.width * 0.86, dx));
        drag.art.style.translate = drag.offset + "px";
        drag.stage.dataset["coverDrag"] = dx < 0 ? "next" : "previous";
      }
    },
    options,
  );

  root.addEventListener(
    "pointerup",
    (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const gesture = drag;
      release(gesture);
      const direction = swipeDirection(
        event.clientX - gesture.x,
        event.clientY - gesture.y,
        gesture.width,
        event.timeStamp - gesture.start,
      );
      if (
        !direction ||
        !gesture.art.isConnected ||
        !gesture.player.matches(openPlayer) ||
        trackKey(gesture.player, gesture.art) !== gesture.key
      ) {
        settle(gesture.art, gesture.offset);
        return;
      }
      transition(gesture.player, gesture.art, direction, gesture.offset);
      selecting = true;
      try {
        skip(direction, gesture.player);
      } finally {
        selecting = false;
      }
    },
    options,
  );

  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    root.addEventListener(
      type,
      (event) => {
        if (
          drag?.id === event.pointerId &&
          (type === "pointercancel" || event.target === drag.stage)
        )
          cancelDrag();
      },
      options,
    );
  }
  root.addEventListener(
    "click",
    (event) => {
      const player = playerFor(event.target);
      const label =
        event.target instanceof Element
          ? event.target.closest("button")?.getAttribute("aria-label")
          : null;
      if (selecting || !player || (label !== "Next" && label !== "Previous")) return;
      const art = player.querySelector<HTMLElement>(".aspect-square");
      if (art) transition(player, art, label === "Next" ? 1 : -1, 0);
    },
    { ...options, capture: true },
  );

  function reset() {
    cancelDrag();
    clearMotion();
  }
  window.addEventListener("blur", reset, options);
  motion.addEventListener("change", reset, options);
  return () => {
    events.abort();
    reset();
  };
}
