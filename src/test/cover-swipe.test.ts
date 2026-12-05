import { describe, expect, it } from "vitest";
import { swipeDirection } from "../lib/cover-swipe";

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
    expect(swipeDirection(47, 0, 160, 300)).toBeNull();
    expect(swipeDirection(49, 0, 160, 300)).toBe(-1);
    expect(swipeDirection(-89, 0, 640, 300)).toBe(1);
  });
});
