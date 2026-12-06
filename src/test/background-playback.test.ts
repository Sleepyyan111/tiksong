import { describe, expect, it, vi } from "vitest";
import { musicController } from "../mobile/background-playback";

function player() {
  const song = document.createElement("audio");
  song.src = "https://example.test/one.mp3";
  let paused = true;
  Object.defineProperty(song, "paused", { get: () => paused });
  const play = vi.fn(async () => { paused = false; song.dispatchEvent(new Event("playing")); });
  song.play = play;
  const systemPause = () => { paused = true; song.dispatchEvent(new Event("pause")); };
  song.pause = systemPause;
  const report = vi.fn();
  const wake = vi.fn();
  const music = musicController(report);
  music.select(song, wake);
  void song.play();
  return { music, song, play, wake, report, systemPause };
}

describe("mobile audio interruptions", () => {
  it("resumes the interrupted song once and wakes its volume output", () => {
    const { music, song, play, wake } = player();
    song.currentTime = 12;
    music.command("interrupt"); music.command("interrupt");
    expect(song.paused).toBe(true);
    music.command("resume"); music.command("resume");
    expect(play).toHaveBeenCalledTimes(2);
    expect(wake).toHaveBeenCalledOnce();
    expect(song.currentTime).toBe(12);
  });
  it("keeps a user's pause, route loss, and denied resume in effect", () => {
    for (const action of ["app", "pause", "cancel"] as const) {
      const { music, song, play } = player();
      music.command("interrupt");
      if (action === "app") song.pause(); else music.command(action);
      music.command("resume");
      expect(song.paused).toBe(true);
      expect(play).toHaveBeenCalledOnce();
    }
  });
  it("does not revive an ended or replaced track", () => {
    const { music, song, play } = player();
    music.command("interrupt");
    song.src = "https://example.test/two.mp3";
    music.command("resume");
    expect(play).toHaveBeenCalledOnce();
    Object.defineProperty(song, "ended", { value: true });
    song.dispatchEvent(new Event("ended"));
    music.command("interrupt"); music.command("resume");
    expect(play).toHaveBeenCalledOnce();
  });
  it("recognizes a system pause arriving before iOS announces the interruption", () => {
    const { music, play, report, systemPause } = player();
    systemPause();
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "suspended" }));
    music.command("interrupt"); music.command("resume");
    expect(play).toHaveBeenCalledTimes(2);
  });
});
