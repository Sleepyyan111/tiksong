import type { DlJob } from "../lib/downloads";
import type { Track } from "../lib/tracks";

export type DownloadBatch = { ids: string[]; playlist?: string };

export function isDownloading(job?: DlJob) {
  return job?.status === "queued" || job?.status === "downloading";
}

// Cached catalogs deliberately omit signed URLs. Count the same audio rows the
// playlist shows, and only count local copies once the storage write has finished.
export function playlistAvailability(
  ids: readonly string[],
  songs: ReadonlyMap<string, Pick<Track, "duration">>,
  downloads: { has(id: string): boolean },
) {
  let tracks = 0,
    downloaded = 0,
    links = 0,
    seconds = 0;
  for (const id of ids) {
    const song = songs.get(id);
    if (!song) continue;
    if (id.startsWith("link-")) {
      links++;
      continue;
    }
    tracks++;
    if (downloads.has(id)) downloaded++;
    seconds += song.duration ?? 0;
  }
  const audio = tracks + (tracks === 1 ? " track" : " tracks");
  const external = links + (links === 1 ? " link" : " links");
  if (!tracks) {
    const summary = links ? external : audio;
    const detail = links ? external + " · Online only" : audio;
    return { tracks, downloaded, complete: false, summary, detail, listing: detail };
  }
  const suffix = links ? " · " + external : "";
  const minutes = seconds ? " · " + Math.max(1, Math.round(seconds / 60)) + " min" : "";
  return {
    tracks,
    downloaded,
    complete: downloaded === tracks,
    summary: audio + suffix,
    detail: audio + minutes + suffix,
    listing: links
      ? downloaded + " of " + tracks + " downloaded" + suffix
      : audio + " · " + downloaded + " downloaded",
  };
}

export function downloadActivity(batch: DownloadBatch | null, jobs: Record<string, DlJob>) {
  if (!batch?.ids.length) return null;
  const total = batch.ids.length;
  let done = 0,
    failed = 0,
    pending = 0,
    fraction = 0;
  for (const id of batch.ids) {
    const job = jobs[id];
    if (isDownloading(job)) {
      pending++;
      // Leave the last step for artwork and the write to offline storage.
      fraction += Math.min(0.99, job!.progress);
    } else if (job?.status === "done") done++;
    else if (job?.status === "error") failed++;
  }
  if (pending) {
    const progress = (done + fraction) / total;
    return {
      text: batch.playlist
        ? "Downloading " + batch.playlist
        : total === 1
          ? "Downloading song"
          : "Downloading songs",
      detail: total === 1 ? Math.floor(progress * 100) + "%" : done + " of " + total,
      progress,
      active: true,
    };
  }
  const text = failed
    ? failed + (failed === 1 ? " download failed" : " downloads failed")
    : done < total
      ? "Download cancelled"
      : batch.playlist
        ? "Playlist downloaded"
        : total === 1
          ? "Song downloaded"
          : "Songs downloaded";
  return {
    text,
    detail: total > 1 ? done + " of " + total : "",
    progress: done / total,
    active: false,
  };
}
