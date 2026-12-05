type RGB = [number, number, number];

// Count small groups of similar pixels. A saturated patch can beat a neutral
// background, but a single bright logo shouldn't determine the whole theme.
export function dominantColor(pixels: Uint8ClampedArray): RGB | undefined {
  const groups = new Map<number, { count: number; sum: RGB }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3]! < 192) continue;
    const r = pixels[i]!,
      g = pixels[i + 1]!,
      b = pixels[i + 2]!;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, sum: [0, 0, 0] };
      groups.set(key, group);
    }
    group.count++;
    group.sum[0] += r;
    group.sum[1] += g;
    group.sum[2] += b;
  }
  let best: RGB | undefined;
  let bestScore = 0;
  for (const { count, sum } of groups.values()) {
    const rgb = sum.map((n) => Math.round(n / count)) as RGB;
    const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255;
    const score = count * (0.32 + 2 * chroma);
    if (score > bestScore) {
      bestScore = score;
      best = rgb;
    }
  }
  return best;
}

function luminance(rgb: RGB) {
  const channels = rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}

function contrast(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function css(rgb: RGB) {
  return `rgb(${rgb.join(" ")})`;
}

export function coverPalette(rgb: RGB) {
  function forSurface(surface: RGB, toward: number) {
    const background = luminance(surface);
    let adjusted = rgb;
    for (let step = 1; step <= 20 && contrast(luminance(adjusted), background) < 4.5; step++) {
      adjusted = rgb.map((v) => Math.round(v + ((toward - v) * step) / 20)) as RGB;
    }
    const lum = luminance(adjusted);
    return { accent: css(adjusted), ink: contrast(lum, 0) > contrast(lum, 1) ? "#000" : "#fff" };
  }
  return {
    raw: css(rgb),
    light: forSurface([243, 244, 246], 0),
    dark: forSurface([42, 44, 49], 255),
  };
}

const cache = new Map<string, ReturnType<typeof coverPalette>>();
const tokens = [
  "--artwork-color",
  "--cover-dark",
  "--cover-dark-ink",
  "--cover-light",
  "--cover-light-ink",
] as const;

/** Binds the active artwork to the document. Disposing also invalidates a pending decode. */
export function applyCoverColor(url?: string) {
  const root = document.documentElement.style;
  const clear = () => tokens.forEach((token) => root.removeProperty(token));
  const paint = (palette: ReturnType<typeof coverPalette>) => {
    const values = [
      palette.raw,
      palette.dark.accent,
      palette.dark.ink,
      palette.light.accent,
      palette.light.ink,
    ];
    tokens.forEach((token, i) => root.setProperty(token, values[i]!));
  };
  clear();
  if (!url) return clear;
  const cached = cache.get(url);
  if (cached) {
    paint(cached);
    return clear;
  }
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.decoding = "async";
  let active = true;
  let cancelRead: (() => void) | undefined;
  const readPalette = () => {
    if (!active) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 40;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(image, 0, 0, 40, 40);
      const rgb = dominantColor(ctx.getImageData(0, 0, 40, 40).data);
      if (!rgb) return;
      const palette = coverPalette(rgb);
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(url, palette);
      paint(palette);
    } catch {
      /* An unreadable cover keeps the neutral theme. */
    }
  };
  image.onload = () => {
    if ("requestIdleCallback" in window) {
      const task = window.requestIdleCallback(readPalette, { timeout: 350 });
      cancelRead = () => window.cancelIdleCallback(task);
    } else {
      const task = setTimeout(readPalette, 48);
      cancelRead = () => clearTimeout(task);
    }
  };
  image.src = url;
  return () => {
    active = false;
    cancelRead?.();
    image.onload = null;
    clear();
  };
}
