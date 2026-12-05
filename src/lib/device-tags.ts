import { parseBlob, selectCover } from "music-metadata";

export async function deviceTags(audio: Blob) {
  try {
    const { common, format } = await parseBlob(audio, { duration: false, skipPostHeaders: true });
    const picture = selectCover(common.picture);
    const cover =
      picture && /^image\/(?:jpeg|jpg|png|webp|gif|avif)$/i.test(picture.format)
        ? new Blob([new Uint8Array(picture.data)], { type: picture.format })
        : undefined;
    return { title: common.title, artist: common.artist, duration: format.duration, cover };
  } catch (error) {
    // A temporary picker or storage read failure can be retried after a restart.
    if (error instanceof DOMException && ["NotReadableError", "NetworkError", "AbortError"].includes(error.name)) return undefined;
    return { title: undefined, artist: undefined, duration: undefined, cover: undefined };
  }
}
