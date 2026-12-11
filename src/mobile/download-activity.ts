import type { DlJob } from "../lib/downloads";

export type DownloadBatch = { ids: string[]; playlist?: string };

export function isDownloading(job?: DlJob) {
  return job?.status === "queued" || job?.status === "downloading";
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
