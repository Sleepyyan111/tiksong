import { dominantColor, coverPalette } from "../lib/cover-color";

type Bridge = {
  act: (action: string, value?: string) => void;
  art: (id: string, large?: boolean) => void;
  refresh: () => void;
};
type Host = Window & {
  tsNative?: Bridge;
  tsNativeSend?: (message: string) => void;
  webkit?: { messageHandlers?: { tikSongLibrary?: { postMessage: (value: string) => void } } };
};
export const host = window as Host;
export function send(value: object) {
  const json = JSON.stringify(value);
  host.tsNativeSend?.(json);
  host.webkit?.messageHandlers?.tikSongLibrary?.postMessage(json);
}
// A 56 pt library cover needs 168 pixels on a 3× screen. Bound both the
// full-size cover and its adjacent swipe previews, and never upscale a JPEG.
export function coverPixels(large: boolean, sourceSide = Infinity) {
  return Math.min(large ? 960 : 168, sourceSide);
}
export function letterArtwork(id: string, artist: string, large = false, owner = "") {
  const palette = ["#25845e", "#a94e78", "#586fa5", "#75549e", "#92652b", "#277985"];
  const hash = [...artist].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)!) >>> 0, 0);
  const color = palette[hash % palette.length]!;
  const canvas = document.createElement("canvas");
  const size = coverPixels(large);
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  ctx.font = "600 " + Math.round(size * 0.58) + "px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  ctx.fillText(Array.from(artist.trim())[0]?.toLocaleUpperCase() || "♪", size / 2, size * 0.53);
  const rgb = color
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16)) as [number, number, number];
  const accent =
    "#" +
    coverPalette(rgb)
      .dark.accent.match(/\d+/g)!
      .map((x) => Number(x).toString(16).padStart(2, "0"))
      .join("");
  send({
    art: id,
    large,
    owner,
    color,
    accent,
    image: canvas.toDataURL("image/jpeg", 0.85).split(",")[1],
  });
}
const pending = new Map<string, Promise<{ image: string; color: string; accent: string }>>();
export function artwork(id: string, source: string, large = false, owner = "") {
  if (!source) return;
  const key = source + (large ? ":hero" : ":thumb");
  let task = pending.get(key);
  if (!task) {
    task = (async () => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = source;
      await img.decode();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const size = coverPixels(large, side);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      );
      const image = canvas.toDataURL("image/jpeg", 0.84).split(",")[1]!;
      ctx.drawImage(canvas, 0, 0, 18, 18);
      const rgb = dominantColor(ctx.getImageData(0, 0, 18, 18).data) ?? [56, 70, 69];
      const channels = coverPalette(rgb).dark.accent.match(/\d+/g)!.map(Number);
      const accent = "#" + channels.map((n) => n.toString(16).padStart(2, "0")).join("");
      return {
        image,
        accent,
        color: "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join(""),
      };
    })();
    if (pending.size >= 90) pending.delete(pending.keys().next().value!);
    pending.set(key, task);
  }
  void task
    .then((value) => send({ art: id, large, owner, ...value }))
    .catch(() => pending.delete(key));
}
