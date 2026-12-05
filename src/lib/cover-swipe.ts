export type SkipDirection = 1 | -1;

const openPlayer = '.fixed.inset-0[aria-hidden="false"]';
const coverStage = ".flex:has(> .aspect-square)";
const easing = "cubic-bezier(.18,.75,.22,1)";

export function swipeDirection(
  dx: number,
  dy: number,
  width: number,
  elapsed: number,
  velocity = dx / Math.max(1, elapsed),
): SkipDirection | null {
  const distance = Math.abs(dx);
  if (distance < Math.abs(dy) * 1.15) return null;
  const threshold = Math.min(60, Math.max(32, width * 0.16));
  const flick = distance >= 22 && Math.sign(dx) * velocity >= 0.38;
  return distance >= threshold || flick ? (dx < 0 ? 1 : -1) : null;
}

function trackKey(player: HTMLElement, art: HTMLElement) {
  if (player.dataset["trackId"]) return player.dataset["trackId"];
  // The earlier online player persists its ID. Two songs can share artwork and credits.
  let savedId: unknown;
  try {
    savedId = JSON.parse(localStorage.getItem("tm-player") ?? "{}")?.currentId;
  } catch {}
  return JSON.stringify([
    savedId,
    art.querySelector("img")?.getAttribute("src"),
    art.parentElement?.nextElementSibling?.textContent,
  ]);
}

interface Gesture extends CoverView {
  id: number;
  x: number;
  y: number;
  start: number;
  samples: { x: number; time: number }[];
  horizontal: boolean;
  scrolling: boolean;
  scrollTop: number;
  startOffset: number;
  offset: number;
}

function measure(player: HTMLElement, stage: HTMLElement, art: HTMLElement) {
  const box = art.getBoundingClientRect();
  const bounds = stage.getBoundingClientRect();
  return {
    player,
    stage,
    art,
    key: trackKey(player, art),
    credits: stage.nextElementSibling as HTMLElement | null,
    width: box.width,
    travel: (box.width + bounds.width) / 2 + 12,
    placement: {
      width: box.width + "px",
      height: box.height + "px",
      top: box.top - bounds.top + "px",
      left: box.left - bounds.left + "px",
      borderRadius: getComputedStyle(art).borderRadius,
    },
  };
}

type CoverView = ReturnType<typeof measure>;
const creditsOffset = (offset: number) => Math.max(-18, Math.min(18, offset * 0.16));
const px = (value: number) => value + "px";
const tilt = (offset: number, width: number) =>
  Math.max(-4, Math.min(4, (offset * 5) / Math.max(1, width)));

/** The existing player owns track selection. The stage owns touch, preview and animation. */
export function bindCoverSwipe(
  root: HTMLElement,
  skip: (direction: SkipDirection, player: HTMLElement) => void,
  previewCover?: (direction: SkipDirection) => string | undefined,
) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const events = new AbortController();
  const options = { signal: events.signal };
  const capture = { ...options, capture: true };
  const animations = new Set<Animation>();
  let drag: Gesture | undefined;
  let frame = 0;
  let echo: HTMLElement | undefined;
  let preview: HTMLElement | undefined;
  let selecting = false;
  let pendingStage: HTMLElement | undefined;
  let lastSkip: { player: HTMLElement; key: CoverView["key"]; deadline: number } | undefined;
  const queuedSkips: SkipDirection[] = [];
  let queueFrame = 0;

  function showCover() {
    pendingStage?.removeAttribute("data-swipe-pending");
    pendingStage = undefined;
  }

  function clearMotion() {
    cancelAnimationFrame(frame);
    showCover();
    for (const animation of animations) animation.cancel();
    animations.clear();
    preview?.remove();
    echo?.remove();
    preview = echo = undefined;
  }

  function animate(
    element: HTMLElement,
    frames: Keyframe[],
    duration: number,
    remove = false,
    delay = 0,
  ) {
    element.style.removeProperty("translate");
    const animation = element.animate(frames, {
      duration,
      easing,
      delay,
      fill: "backwards",
    });
    animations.add(animation);
    animation.onfinish = () => {
      animations.delete(animation);
      if (remove) {
        element.remove();
        if (element === echo) echo = undefined;
        if (element === preview) preview = undefined;
      }
    };
    return animation;
  }

  function slide(element: HTMLElement, from: number, to: number, duration: number, remove = false) {
    animate(element, [{ translate: px(from) }, { translate: px(to) }], duration, remove);
  }

  function release(gesture: Gesture) {
    drag = undefined;
    gesture.art =
      gesture.stage.querySelector<HTMLElement>(":scope > .aspect-square") ?? gesture.art;
    gesture.credits = gesture.stage.nextElementSibling as HTMLElement | null;
    gesture.player.removeAttribute("data-cover-held");
    gesture.stage.style.removeProperty("--cover-offset");
    gesture.stage.style.removeProperty("--cover-tilt");
    gesture.credits?.style.removeProperty("translate");
    if (gesture.player.hasPointerCapture(gesture.id))
      gesture.player.releasePointerCapture(gesture.id);
  }

  function settle(view: CoverView, offset: number) {
    view.art.style.removeProperty("translate");
    view.credits?.style.removeProperty("translate");
    if (motion.matches || !offset || !view.stage.isConnected) {
      clearMotion();
      return;
    }
    animate(
      view.art,
      [
        { translate: px(offset), rotate: tilt(offset, view.width) + "deg" },
        { translate: "0px", rotate: "0deg" },
      ],
      270,
    );
    if (view.credits) slide(view.credits, creditsOffset(offset), 0, 230);
    if (preview) {
      const edge = Number(preview.dataset["direction"]) * view.travel;
      slide(preview, edge + offset, edge, 230, true);
    }
  }

  function cancelDrag() {
    if (!drag) return;
    const gesture = drag;
    release(gesture);
    settle(gesture, gesture.offset);
  }

  function positionLayer(element: HTMLElement, view: CoverView) {
    element.setAttribute("aria-hidden", "true");
    element.inert = true;
    Object.assign(element.style, view.placement);
    view.stage.append(element);
  }

  function updatePreview(
    view: CoverView,
    offset: number,
    direction: SkipDirection = offset < 0 ? 1 : -1,
  ) {
    if (preview?.dataset["direction"] !== String(direction)) {
      preview?.remove();
      preview = document.createElement("div");
      preview.className = "cover-swipe-preview";
      preview.dataset["direction"] = String(direction);
      const url = previewCover?.(direction);
      if (url) {
        const image = new Image();
        image.alt = "";
        image.decoding = "async";
        image.draggable = false;
        image.onerror = () => image.remove();
        image.src = url;
        preview.append(image);
      }
      positionLayer(preview, view);
    }
    const layer = preview!;
    layer.style.translate = px(direction * view.travel + offset);
    return layer;
  }

  function transition(
    view: CoverView,
    direction: SkipDirection,
    offset: number,
    anticipate: boolean,
  ) {
    if (motion.matches) return;
    const { art, stage, player, travel } = view;
    const copy = art.cloneNode(true) as HTMLElement;
    copy.classList.remove("aspect-square", "player-track-art");
    copy.classList.add("cover-swipe-echo");
    copy.style.translate = px(offset);
    copy.style.rotate = tilt(offset, view.width) + "deg";
    copy.style.scale = "1";
    positionLayer(copy, view);
    echo = copy;
    pendingStage = stage;
    stage.setAttribute("data-swipe-pending", "");
    const duration = 240;
    const deadline = performance.now() + 500;
    const arrival: Keyframe[] = [
      { translate: px(direction * travel + offset) },
      { translate: "0px" },
    ];
    function moveOutgoing() {
      return animate(
        copy,
        [
          { translate: px(offset), rotate: tilt(offset, view.width) + "deg" },
          { translate: px(-direction * travel), rotate: -direction * 4 + "deg" },
        ],
        duration,
        true,
      );
    }

    // Keep the incoming layer moving even if React replaces the real artwork
    // midway through the slide. Only its contents change on selection.
    const layer = updatePreview(view, offset, direction);
    let flight: Animation;
    let confirmed = false;
    function startFlight() {
      moveOutgoing();
      flight = animate(layer, arrival, duration);
      flight.finished.then(
        () => {
          if (confirmed && preview === layer) clearMotion();
        },
        () => {},
      );
    }
    if (anticipate) startFlight();

    function onSelection() {
      const incoming = stage.querySelector<HTMLElement>(":scope > .aspect-square");
      if (!incoming || !stage.isConnected || !player.matches(openPlayer) || motion.matches) {
        art.style.removeProperty("translate");
        view.credits?.style.removeProperty("translate");
        clearMotion();
        return;
      }
      if (trackKey(player, incoming) === view.key) {
        if (performance.now() < deadline) {
          frame = requestAnimationFrame(onSelection);
          return;
        }
        clearMotion();
        settle(view, anticipate ? -direction * travel : offset);
        return;
      }
      confirmed = true;
      if (!anticipate) startFlight();
      if (flight.playState === "finished") {
        clearMotion();
        return;
      }
      layer.setAttribute("data-selected", "");
      const cover = incoming.firstElementChild;
      const source = cover instanceof HTMLImageElement ? cover.src : undefined;
      if (cover && (!source || layer.querySelector("img")?.src !== source)) {
        const artwork = cover.cloneNode(true) as HTMLElement;
        if (artwork instanceof HTMLImageElement) artwork.decoding = "async";
        layer.replaceChildren(artwork);
      }
      const credits = stage.nextElementSibling;
      if (credits instanceof HTMLElement)
        slide(credits, direction * 24 + creditsOffset(offset), 0, 175);
    }
    frame = requestAnimationFrame(onSelection);
  }

  function playerFor(target: EventTarget | null) {
    const player = target instanceof Element ? target.closest<HTMLElement>(openPlayer) : null;
    // A hosted deployment of the new React player already owns its gestures.
    return player && (player === root || !player.hasAttribute("data-cover-player")) ? player : null;
  }

  function suppressArtworkMenu(event: Event) {
    if (
      playerFor(event.target) &&
      event.target instanceof Element &&
      event.target.closest(coverStage)
    )
      event.preventDefault();
  }
  root.addEventListener("contextmenu", suppressArtworkMenu, options);
  root.addEventListener("dragstart", suppressArtworkMenu, options);

  function commit(view: CoverView, direction: SkipDirection, offset: number) {
    transition(view, direction, offset, true);
    view.art.style.removeProperty("translate");
    view.credits?.style.removeProperty("translate");
    lastSkip = { player: view.player, key: view.key, deadline: performance.now() + 500 };
    selecting = true;
    try {
      skip(direction, view.player);
    } finally {
      selecting = false;
    }
  }

  // Two gestures may finish before a busy player has rendered the first selection.
  // Dispatch each subsequent skip against the updated queue position.
  function drainQueue() {
    queueFrame = 0;
    const player = lastSkip?.player;
    const art = player?.querySelector<HTMLElement>(".aspect-square");
    if (!lastSkip || !player?.matches(openPlayer) || !art?.parentElement || !player.isConnected) {
      queuedSkips.length = 0;
      return;
    }
    if (
      !drag &&
      (lastSkip.key !== trackKey(player, art) || performance.now() >= lastSkip.deadline)
    ) {
      const direction = queuedSkips.shift();
      if (direction) {
        clearMotion();
        commit(measure(player, art.parentElement, art), direction, 0);
      }
    }
    if (queuedSkips.length) queueFrame = requestAnimationFrame(drainQueue);
  }

  root.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) {
        cancelDrag();
        return;
      }
      const player = playerFor(event.target);
      const stage =
        event.target instanceof Element ? event.target.closest<HTMLElement>(coverStage) : null;
      const art = stage?.querySelector<HTMLElement>(":scope > .aspect-square");
      if (
        !player ||
        !stage ||
        !art ||
        event.button !== 0 ||
        player.dataset["coverPlayer"] === "unavailable"
      )
        return;

      cancelDrag();
      // You can catch a moving cover, or start a fresh swipe in the space it just vacated.
      let startOffset = 0;
      if (!motion.matches) {
        const moving = preview?.hasAttribute("data-selected") ? preview : art;
        const box = moving.getBoundingClientRect();
        if (
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        )
          startOffset = parseFloat(getComputedStyle(moving).translate) || 0;
      }
      clearMotion();
      art.style.removeProperty("translate");
      (stage.nextElementSibling as HTMLElement | null)?.style.removeProperty("translate");
      const view = measure(player, stage, art);
      if (!motion.matches) {
        stage.style.setProperty("--cover-offset", px(startOffset));
        player.setAttribute("data-cover-held", "");
      }
      drag = {
        ...view,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        start: event.timeStamp,
        samples: [{ x: event.clientX, time: event.timeStamp }],
        horizontal: false,
        scrolling: false,
        scrollTop: player.scrollTop,
        startOffset,
        offset: startOffset,
      };
      player.setPointerCapture(event.pointerId);
    },
    options,
  );

  function sample(gesture: Gesture, event: PointerEvent) {
    const last = gesture.samples[gesture.samples.length - 1]!;
    if (event.clientX === last.x) return;
    gesture.samples = gesture.samples.filter((point) => event.timeStamp - point.time <= 110);
    // A held finger produces no events. Keep its known position as the start of
    // the new movement burst, even if the WebView delivers only two move events.
    if (!gesture.samples.length && event.type === "pointermove") {
      gesture.samples.push({ x: last.x, time: event.timeStamp - 40 });
    }
    gesture.samples.push({ x: event.clientX, time: event.timeStamp });
  }

  window.addEventListener(
    "pointermove",
    (event) => {
      const g = drag;
      if (!g || event.pointerId !== g.id) return;
      if (event.pointerType === "mouse" && !(event.buttons & 1)) {
        cancelDrag();
        return;
      }
      sample(g, event);
      const dx = event.clientX - g.x,
        dy = event.clientY - g.y;
      if (!g.horizontal) {
        if (
          event.pointerType === "touch" &&
          !g.scrolling &&
          Math.abs(dy) > 28 &&
          Math.abs(dy) > Math.abs(dx) * 1.6
        ) {
          // Hand a deliberate vertical swipe to the player only when it can scroll in that direction.
          const limit = g.player.scrollHeight - g.player.clientHeight;
          g.scrolling = dy > 0 ? g.scrollTop > 1 : g.scrollTop < limit - 1;
        }
        if (g.scrolling) {
          g.player.scrollTop = g.scrollTop - dy;
          return;
        }
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 1.1) return;
        g.horizontal = true;
      }
      if (motion.matches) return;
      g.offset = Math.max(-g.travel, Math.min(g.travel, g.startOffset + dx * 1.15));
      g.stage.style.setProperty("--cover-offset", px(g.offset));
      g.stage.style.setProperty("--cover-tilt", tilt(g.offset, g.width) + "deg");
      const currentArt = g.stage.querySelector<HTMLElement>(":scope > .aspect-square");
      // Replaced artwork inherits the held position. Refresh its preview when movement resumes.
      if (currentArt && currentArt !== g.art) {
        g.art = currentArt;
        g.key = trackKey(g.player, currentArt);
        g.credits = g.stage.nextElementSibling as HTMLElement | null;
        preview?.remove();
        preview = undefined;
      }
      if (g.credits) g.credits.style.translate = px(creditsOffset(g.offset));
      updatePreview(g, g.offset);
    },
    capture,
  );

  window.addEventListener(
    "pointerup",
    (event) => {
      const g = drag;
      if (!g || event.pointerId !== g.id) return;
      release(g);
      sample(g, event);
      const first = g.samples[0]!;
      const last = g.samples[g.samples.length - 1]!;
      const dt = last.time - first.time;
      const velocity =
        event.timeStamp - last.time > 110 ? 0 : dt > 0 ? (last.x - first.x) / dt : undefined;
      const direction = swipeDirection(
        event.clientX - g.x,
        g.horizontal ? 0 : event.clientY - g.y,
        g.width,
        event.timeStamp - g.start,
        velocity,
      );
      const liveArt = g.stage.querySelector<HTMLElement>(":scope > .aspect-square");
      if (
        g.scrolling ||
        !direction ||
        !liveArt ||
        !g.stage.isConnected ||
        !g.player.matches(openPlayer)
      ) {
        settle(g, g.offset);
        return;
      }
      const key = trackKey(g.player, liveArt);
      const recent = lastSkip?.player === g.player && performance.now() < lastSkip.deadline;
      if (queuedSkips.length || (recent && lastSkip?.key === key)) {
        settle(g, g.offset);
        queuedSkips.push(direction);
        if (!queueFrame) queueFrame = requestAnimationFrame(drainQueue);
      } else if (key === g.key) {
        commit(g, direction, g.offset);
      } else {
        commit(measure(g.player, g.stage, liveArt), direction, g.offset);
      }
    },
    capture,
  );

  window.addEventListener(
    "pointercancel",
    (event) => {
      if (drag?.id === event.pointerId) cancelDrag();
    },
    capture,
  );
  // Capture can transfer during a long press. Window listeners keep tracking the
  // same pointer until its actual up/cancel event, including outside the cover.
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
      if (art?.parentElement) {
        cancelDrag();
        clearMotion();
        if (player.dataset["coverPlayer"] === "unavailable") return;
        if (
          label === "Previous" &&
          Number(player.querySelector('[role="slider"]')?.getAttribute("aria-valuenow")) > 3
        )
          return;
        transition(
          measure(player, art.parentElement, art),
          label === "Next" ? 1 : -1,
          0,
          label === "Next",
        );
      }
    },
    { ...options, capture: true },
  );

  function reset() {
    cancelAnimationFrame(queueFrame);
    queueFrame = 0;
    queuedSkips.length = 0;
    lastSkip = undefined;
    cancelDrag();
    clearMotion();
  }
  window.addEventListener("blur", reset, options);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) reset();
    },
    options,
  );
  motion.addEventListener("change", reset, options);
  return () => {
    events.abort();
    reset();
  };
}
