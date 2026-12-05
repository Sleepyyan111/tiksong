import { describe, expect, it } from "vitest";
import { coverPalette, dominantColor } from "@/lib/cover-color";

describe("cover accent", () => {
  it("uses a representative artwork color and ignores transparent pixels", () => {
    const rose = [190, 42, 94, 255];
    const pixels = Uint8ClampedArray.from([...rose, ...rose, 0, 0, 0, 255, 0, 240, 20, 0]);
    expect(dominantColor(pixels)).toEqual([190, 42, 94]);
    expect(dominantColor(Uint8ClampedArray.from([0, 0, 0, 0]))).toBeUndefined();
  });
  it("uses neutral tones for monochrome covers and adjusts extreme colors for each theme", () => {
    expect(coverPalette([0, 0, 0]).light.accent).toBe("rgb(0 0 0)");
    expect(coverPalette([0, 0, 0]).dark.accent).not.toBe("rgb(0 0 0)");
    expect(coverPalette([255, 255, 255]).light.accent).not.toBe("rgb(255 255 255)");
    expect(coverPalette([255, 255, 255]).dark.ink).toBe("#000");
  });
});
