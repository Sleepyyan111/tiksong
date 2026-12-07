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
      const size = large ? 420 : 88;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d")!;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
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
      const image = canvas.toDataURL("image/jpeg", 0.76).split(",")[1]!;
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
