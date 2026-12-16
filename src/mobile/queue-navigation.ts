// A stream can still be playing when the phone goes offline. Keep it as the anchor
// while looking for playable neighbors, without hiding unavailable rows in Queue.
export function queueNavigation<T extends { id: string }>(
  queue: readonly T[],
  currentId: string | undefined,
  playable: (track: T) => boolean,
  shuffle: boolean,
) {
  const index = queue.findIndex((track) => track.id === currentId);
  function neighbor(direction: number) {
    if (index < 0) return "";
    for (let step = 1; step < queue.length; step++) {
      const track = queue[(index + direction * step + queue.length) % queue.length]!;
      if (track.id !== currentId && playable(track)) return track.id;
    }
    return "";
  }
  const next = neighbor(1);
  return {
    canSkip: !!next,
    // Shuffle picks the next song in AVPlayer, so a fixed preview would be misleading.
    neighbors: next && !shuffle ? [neighbor(-1), next] : [],
  };
}
