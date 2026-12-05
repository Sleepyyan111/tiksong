import { describe, expect, it, vi } from "vitest";
import { bindCoverSwipe, swipeDirection } from "../lib/cover-swipe";

describe("cover swipe", () => {
  it("moves forward on a left swipe and back on a right swipe", () => {
    expect(swipeDirection(-110, 12, 340, 420)).toBe(1);
    expect(swipeDirection(110, -12, 340, 420)).toBe(-1);
  });

  it("accepts a short intentional flick but ignores small or slow movements", () => {
    expect(swipeDirection(-35, 3, 340, 50)).toBe(1);
    expect(swipeDirection(-35, 3, 340, 220)).toBeNull();
    expect(swipeDirection(19, 0, 340, 10)).toBeNull();
    expect(swipeDirection(0, 0, 340, 0)).toBeNull();
  });

  it("leaves vertical scrolling and diagonal drags alone", () => {
    expect(swipeDirection(25, 100, 340, 50)).toBeNull();
    expect(swipeDirection(-100, 90, 340, 130)).toBeNull();
  });

  it("scales the threshold for small covers and caps it on tablets", () => {
    expect(swipeDirection(31, 0, 160, 300)).toBeNull();
    expect(swipeDirection(32, 0, 160, 300)).toBe(-1);
    expect(swipeDirection(-61, 0, 640, 300)).toBe(1);
  });

  it("recognizes a flick after resting a finger, and ignores a reversed or stationary finish", () => {
    expect(swipeDirection(-26, 6, 340, 800, -0.65)).toBe(1);
    expect(swipeDirection(-26, 6, 340, 800, 0.65)).toBeNull();
    expect(swipeDirection(-26, 6, 340, 800, 0)).toBeNull();
  });

  it("accepts a measured thumb swipe with some vertical drift", () => {
    expect(swipeDirection(56, 38, 340, 600)).toBe(-1);
    expect(swipeDirection(56, 76, 340, 600)).toBeNull();
  });

  it("keeps a held cover through jitter, capture loss and artwork replacement until release", () => {
    vi.useFakeTimers();
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const media = vi.spyOn(window, "matchMedia").mockReturnValue({ ...preference, matches: true });
    const panel = document.createElement("div");
    panel.className = "fixed inset-0";
    panel.setAttribute("aria-hidden", "false");
    panel.dataset["trackId"] = "a";
    panel.innerHTML = '<div class="flex"><div class="aspect-square"></div></div><div>Song</div>';
    document.body.append(panel);
    panel.setPointerCapture = () => {};
    panel.hasPointerCapture = () => false;
    const stage = panel.firstElementChild!;
    const skip = vi.fn();
    const dispose = bindCoverSwipe(panel, skip);
    function pointer(type: string, x: number, y: number, target: EventTarget = stage) {
      const event = new MouseEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        buttons: type === "pointerup" ? 0 : 1,
      });
      Object.assign(event, { pointerId: 1, pointerType: "touch", isPrimary: true });
      Object.defineProperty(event, "timeStamp", { value: performance.now() });
      target.dispatchEvent(event);
    }
    try {
      pointer("pointerdown", 130, 100);
      vi.advanceTimersByTime(1600);
      expect(
        stage.dispatchEvent(new Event("contextmenu", { bubbles: true, cancelable: true })),
      ).toBe(false);
      pointer("pointermove", 132, 118);
      pointer("pointermove", 70, 120);
      pointer("lostpointercapture", 70, 120, panel);
      stage.firstElementChild!.replaceWith(stage.firstElementChild!.cloneNode(true));
      panel.dataset["trackId"] = "b";
      vi.advanceTimersByTime(5000);
      expect(skip).not.toHaveBeenCalled();
      pointer("pointermove", 28, 132, window);
      pointer("pointerup", 28, 132, window);
      expect(skip).toHaveBeenCalledExactlyOnceWith(1, panel);
      pointer("pointerdown", 130, 100);
      pointer("pointermove", 62, 100);
      pointer("pointercancel", 62, 100);
      pointer("pointerup", 62, 100);
      expect(skip).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(600);
      pointer("pointerdown", 130, 100);
      vi.advanceTimersByTime(1200);
      pointer("pointermove", 118, 100);
      vi.advanceTimersByTime(16);
      pointer("pointermove", 102, 100);
      vi.advanceTimersByTime(54);
      pointer("pointerup", 102, 100);
      expect(skip).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(600);
      pointer("pointerdown", 130, 100);
      pointer("pointermove", 104, 100);
      vi.advanceTimersByTime(1200);
      pointer("pointerup", 104, 100);
      expect(skip).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
      panel.remove();
      media.mockRestore();
      vi.useRealTimers();
    }
  });

  it("applies two fast swipes in order when the player commits its selection late", () => {
    vi.useFakeTimers();
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const media = vi.spyOn(window, "matchMedia").mockReturnValue({ ...preference, matches: true });
    const panel = document.createElement("div");
    panel.className = "fixed inset-0";
    panel.setAttribute("aria-hidden", "false");
    panel.dataset["trackId"] = "0";
    panel.innerHTML = '<div class="flex"><div class="aspect-square"></div></div><div>Song</div>';
    document.body.append(panel);
    const stage = panel.firstElementChild as HTMLElement;
    panel.setPointerCapture = () => {};
    panel.hasPointerCapture = () => false;
    const selections: number[] = [];
    const dispose = bindCoverSwipe(panel, (direction) => {
      const next = Number(panel.dataset["trackId"]) + direction;
      selections.push(next);
      setTimeout(() => {
        panel.dataset["trackId"] = String(next);
      }, 140);
    });
    function pointer(type: string, x: number) {
      const event = new MouseEvent(type, { bubbles: true, clientX: x });
      Object.assign(event, { pointerId: 1, isPrimary: true });
      stage.dispatchEvent(event);
    }
    try {
      for (let i = 0; i < 2; i++) {
        pointer("pointerdown", 150);
        pointer("pointermove", 76);
        pointer("pointerup", 70);
      }
      expect(selections).toEqual([1]);
      vi.advanceTimersByTime(350);
      expect(selections).toEqual([1, 2]);
      expect(panel.dataset["trackId"]).toBe("2");
    } finally {
      dispose();
      panel.remove();
      media.mockRestore();
      vi.useRealTimers();
    }
  });
});
