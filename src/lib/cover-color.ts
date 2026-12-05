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
let binding: object | undefined;
let paintedPanel: HTMLElement | null = null;
let watchPanel: MutationObserver | undefined;

function resetPanel() {
  watchPanel?.disconnect();
  watchPanel = undefined;
  for (const token of tokens) paintedPanel?.style.removeProperty(token);
  paintedPanel = null;
}

function displayPalette(palette?: ReturnType<typeof coverPalette>) {
  const panel = document.querySelector<HTMLElement>('.fixed.inset-0[aria-hidden="false"]');
  if (panel !== paintedPanel) resetPanel();
  const target = panel ?? document.documentElement;
  const values = palette && [
    palette.raw,
    palette.dark.accent,
    palette.dark.ink,
    palette.light.accent,
    palette.light.ink,
  ];
  tokens.forEach((token, i) => {
    if (values) target.style.setProperty(token, values[i]!);
    else if (panel) target.style.setProperty(token, "initial");
    else target.style.removeProperty(token);
  });
  if (!panel) return;
  paintedPanel = panel;
  watchPanel?.disconnect();
  watchPanel = new MutationObserver(() => {
    if (panel.getAttribute("aria-hidden") !== "false") displayPalette(palette);
  });
  watchPanel.observe(panel, { attributes: true, attributeFilter: ["aria-hidden"] });
}

/** Binds the active artwork to the document. Disposing also invalidates a pending decode. */
export function applyCoverColor(url?: string) {
  const owner = {};
  binding = owner;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let image: HTMLImageElement | undefined;
  let bitmap: ImageBitmap | undefined;
  function applyWhenSettled() {
    if (binding !== owner) return;
    // Theme tokens are inherited by the entire library. Changing them during
    // a swipe makes the WebView restyle the list underneath the player.
    if (document.querySelector("[data-swipe-pending], [data-cover-held]")) {
      timer = setTimeout(applyWhenSettled, 80);
      return;
    }
    if (!url) {
      displayPalette();
      return;
    }
    const cached = cache.get(url);
    if (cached) {
      displayPalette(cached);
      return;
    }
    if (!image) {
      image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.onload = async () => {
        const source = image!;
        try {
          if (typeof createImageBitmap === "function") {
            const small = await createImageBitmap(source, { resizeWidth: 40, resizeHeight: 40 });
            if (binding !== owner) {
              small.close();
              return;
            }
            bitmap = small;
          } else await source.decode();
        } catch {
          /* The canvas can also sample the loaded image directly. */
        }
        applyWhenSettled();
      };
      image.onerror = () => {
        if (binding === owner) displayPalette();
      };
      image.src = url;
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 40;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        displayPalette();
        return;
      }
      ctx.drawImage(bitmap ?? image, 0, 0, 40, 40);
      const rgb = dominantColor(ctx.getImageData(0, 0, 40, 40).data);
      if (!rgb) {
        displayPalette();
        return;
      }
      const palette = coverPalette(rgb);
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(url, palette);
      displayPalette(palette);
    } catch {
      displayPalette();
    } finally {
      bitmap?.close();
      bitmap = undefined;
    }
  }
  timer = setTimeout(applyWhenSettled, 32);
  return () => {
    clearTimeout(timer);
    bitmap?.close();
    bitmap = undefined;
    if (image) image.onload = image.onerror = null;
    if (binding === owner) {
      binding = undefined;
      // Replacing a track keeps its predecessor's accent until its own is ready.
      queueMicrotask(() => {
        if (binding) return;
        resetPanel();
        for (const token of tokens) document.documentElement.style.removeProperty(token);
      });
    }
  };
}
