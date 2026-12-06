// Large lock-screen images can be decoded on the WebView's rendering thread.
// Send track details immediately and give the system a small, reusable cover.
const thumbnails = new Map<string, string>();
const edge = 192;

export function publishMediaMetadata(
  metadata: MediaMetadata | null,
  write: (value: MediaMetadata | null) => void,
): () => void {
  const source = metadata?.artwork[0]?.src;
  if (!metadata || !source || metadata.artwork.length !== 1 || document.hidden) {
    write(metadata);
    return () => {};
  }
  const { title, artist, album } = metadata;
  const details = (url?: string) =>
    new MediaMetadata({
      title,
      artist,
      album,
      artwork: url ? [{ src: url, sizes: "192x192", type: "image/png" }] : [],
    });
  return prepareMediaThumbnail(source, (url) => write(url === null ? metadata : details(url)));
}

// null falls back to the original artwork, undefined publishes track details while preparing.
export function prepareMediaThumbnail(source: string, write: (url: string | null | undefined) => void): () => void {
  const cached = thumbnails.get(source);
  if (cached) {
    write(cached);
    return () => {};
  }
  if (document.hidden) { write(null); return () => {}; }
  write(undefined);
  let active = true;
  let image: HTMLImageElement | undefined;
  let timer: ReturnType<typeof setTimeout>;
  function finish(value: string | null) {
    if (!active) return;
    dispose();
    write(value);
  }
  function onVisibilityChange() {
    if (document.hidden) finish(null);
  }
  function dispose() {
    active = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (image) {
      image.onload = image.onerror = null;
      image.removeAttribute("src");
    }
  }
  async function prepare() {
    if (!active) return;
    if (document.querySelector("[data-swipe-pending], [data-cover-held]")) {
      timer = setTimeout(prepare, 80);
      return;
    }
    try {
      if (!image) {
        image = new Image();
        image.crossOrigin = "anonymous";
        image.decoding = "async";
        image.src = source!;
        await image.decode();
        if (active) void prepare();
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = edge;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        finish(null);
        return;
      }
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      ctx.drawImage(
        image,
        (image.naturalWidth - side) / 2,
        (image.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        edge,
        edge,
      );
      const url = canvas.toDataURL("image/png");
      if (thumbnails.size >= 12) thumbnails.delete(thumbnails.keys().next().value!);
      thumbnails.set(source!, url);
      finish(url);
    } catch {
      finish(null);
    }
  }
  document.addEventListener("visibilitychange", onVisibilityChange);
  timer = setTimeout(prepare, 60);
  return dispose;
}

/** Older hosted versions assign full-size artwork directly to this MediaSession. */
export function adaptHostedMediaArtwork() {
  const session = navigator.mediaSession;
  if (!session || Object.hasOwn(session, "metadata")) return;
  const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session), "metadata");
  if (!native?.set || !native.get) return;
  let cancel: (() => void) | undefined;
  try {
    Object.defineProperty(session, "metadata", {
      configurable: true,
      get: () => native.get!.call(session),
      set(value: MediaMetadata | null) {
        cancel?.();
        cancel = publishMediaMetadata(value, (small) => native.set!.call(session, small));
      },
    });
  } catch {
    return;
  }
  return () => {
    cancel?.();
    Reflect.deleteProperty(session, "metadata");
  };
}
