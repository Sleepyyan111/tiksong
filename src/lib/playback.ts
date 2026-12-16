import type { Track } from "./tracks";

/** An explicit playlist owns playback; selecting a library song leaves that playlist. */
export function playbackSelection(id: string, library: Track[], active: Track[], context?: Track[]) {
  const candidates = context ?? (library.some((track) => track.id === id) ? library : active);
  const track = candidates.find((item) => item.id === id);
  const audioUrl = track?.audioUrl || (track?.soundCloudStream ? track.source_url : undefined);
  if (!track || !audioUrl) return null;
  return { track, audioUrl, context: context ?? (library.some((item) => item.id === id) ? null : active) };
}

export function endVolume(volume: number, time: number, duration: number, enabled: boolean, seconds: number) {
  if (!enabled || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time) || !Number.isFinite(seconds) || seconds <= 0) return volume;
  return volume * Math.min(1, Math.max(0, (duration - time) / Math.min(seconds, duration)));
}
