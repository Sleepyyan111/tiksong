import { describe, expect, it } from "vitest";
import { endVolume, playbackSelection } from "@/lib/playback";
import type { Track } from "@/lib/tracks";

const track = (id: string): Track => ({
  id, title: id, tiktok_id: id, source_url: "https://soundcloud.com/artist/track", artist: null,
  creator: null, duration: 60, audio_path: `${id}.mp3`, cover_path: null, position: 0,
  removed: false, created_at: "2026-12-05", audioUrl: `https://example.com/${id}.mp3`,
});

describe("Playback selection", () => {
  it("leaves a playlist when a song is selected from the library", () => {
    const selected = playbackSelection("library", [track("library")], [track("shared")]);
    expect(selected?.track.id).toBe("library");
    expect(selected?.context).toBeNull();
  });
  it("keeps an explicitly selected playlist, even for a library song", () => {
    const playlist = [track("library"), track("shared")];
    expect(playbackSelection("library", [track("library")], playlist, playlist)?.context).toBe(playlist);
  });
  it("keeps shared playback when the song is not in the library", () => {
    const shared = [track("shared")];
    expect(playbackSelection("shared", [], shared)?.context).toBe(shared);
  });
  it("does not select unplayable tracks", () => {
    expect(playbackSelection("missing", [], [])).toBeNull();
  });
});

describe("End-of-song fade", () => {
  it("fades to half volume with three seconds left in a six-second fade", () => {
    expect(endVolume(0.8, 57, 60, true, 6)).toBeCloseTo(0.4);
    expect(endVolume(0.8, 60, 60, true, 6)).toBe(0);
  });
  it("restores volume when fading is disabled", () => {
    expect(endVolume(0.8, 59, 60, false, 6)).toBe(0.8);
  });
  it("uses the last six seconds of a short clip and caps longer fades at its duration", () => {
    expect(endVolume(0.8, 5, 8, true, 6)).toBeCloseTo(0.4);
    expect(endVolume(0.8, 4, 8, true, 12)).toBeCloseTo(0.4);
    expect(endVolume(0.8, 0, 3, true, 12)).toBe(0.8);
    expect(endVolume(0.8, 3, 3, true, 12)).toBe(0);
    expect(endVolume(0.8, 0, NaN, true, 6)).toBe(0.8);
  });
});
