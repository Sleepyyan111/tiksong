import { afterEach, expect, it, vi } from "vitest";
import { PlaybackOutput, type OutputSettings } from "../lib/playback-output";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("combines the slider with the current fade position across seeks, pause and track changes", () => {
  vi.useFakeTimers();
  const preferences = { volume: 0.8, seconds: 6, fade: true };
  const output = new PlaybackOutput(() => preferences);
  const audio = document.createElement("audio");
  Object.defineProperties(audio, { duration: { value: 8 }, paused: { value: false } });
  audio.currentTime = 5;
  output.prepare(audio);
  audio.dispatchEvent(new Event("playing"));
  expect(audio.volume).toBeCloseTo(0.4);
  preferences.volume = 0.4;
  output.update(audio);
  expect(audio.volume).toBeCloseTo(0.2);
  audio.currentTime = 6.5;
  vi.advanceTimersByTime(40);
  expect(audio.volume).toBeCloseTo(0.1);
  audio.dispatchEvent(new Event("pause"));
  expect(vi.getTimerCount()).toBe(0);
  audio.currentTime = 1;
  audio.dispatchEvent(new Event("seeking"));
  expect(audio.volume).toBe(0.4);
  const next = document.createElement("audio");
  output.prepare(next);
  expect(next.volume).toBe(0.4);
  preferences.volume = 0;
  output.update(next);
  expect(next.volume).toBe(0);
  output.dispose();
});

it("schedules the fade on the audio clock and cancels that ramp when disabled", () => {
  const ramp = vi.fn();
  const set = vi.fn();
  const cancel = vi.fn();
  const source = vi.fn(() => ({ connect: vi.fn() }));
  vi.stubGlobal("tikSongFilePlayer", true);
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      currentTime = 10;
      createMediaElementSource = source;
      createGain() {
        return {
          connect: vi.fn(),
          disconnect: vi.fn(),
          gain: {
            cancelScheduledValues: cancel,
            setValueAtTime: set,
            linearRampToValueAtTime: ramp,
          },
        };
      }
      async close() {}
    },
  );
  const prefs: OutputSettings = { volume: 0.6, seconds: 6, fade: true };
  const output = new PlaybackOutput(() => prefs);
  const audio = document.createElement("audio");
  Object.defineProperties(audio, { duration: { value: 8 }, paused: { value: false } });
  audio.currentTime = 5;
  audio.playbackRate = 2;
  output.prepare(audio);
  audio.dispatchEvent(new Event("playing"));
  expect(set).toHaveBeenLastCalledWith(0.3, 10);
  expect(ramp).toHaveBeenLastCalledWith(0, 11.5);
  expect(audio.volume).toBe(1);
  ramp.mockClear();
  prefs.fade = false;
  output.update(audio);
  expect(cancel).toHaveBeenLastCalledWith(10);
  expect(set).toHaveBeenLastCalledWith(0.6, 10);
  expect(ramp).not.toHaveBeenCalled();
  output.prepare(audio);
  expect(source).toHaveBeenCalledTimes(1);
  output.dispose();
});
