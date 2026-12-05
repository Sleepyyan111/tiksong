import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PlayerProvider, usePlayer } from "../lib/player";

vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({}) }));
vi.mock("../lib/tracks", () => ({ tracksQuery: {} }));
vi.mock("../lib/settings", () => ({ useSettings: () => ({ settings: {} }) }));
vi.mock("../lib/downloads", () => {
  const offline = ["a", "b", "c"].map((id) => ({ id, title: id, audioUrl: "blob:" + id }));
  const localUrl = (id: string) => ({ audio: "blob:" + id });
  return { useDownloads: () => ({ offline, localUrl, loading: false }) };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function openPlayer() {
  const elements: HTMLAudioElement[] = [];
  vi.stubGlobal(
    "Audio",
    class {
      constructor() {
        const el = document.createElement("audio");
        let paused = true;
        Object.defineProperties(el, {
          readyState: { get: () => (el.hasAttribute("src") ? 4 : 0) },
          paused: { get: () => paused },
          duration: { value: 30 },
        });
        el.load = vi.fn();
        el.pause = vi.fn(() => {
          paused = true;
          el.dispatchEvent(new Event("pause"));
        });
        el.play = vi.fn(async () => {
          paused = false;
          el.dispatchEvent(new Event("play"));
          el.dispatchEvent(new Event("playing"));
        });
        elements.push(el);
        return el;
      }
    },
  );
  const { result } = renderHook(usePlayer, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <PlayerProvider deviceOnly>{children}</PlayerProvider>
    ),
  });
  act(() => result.current.playTrack("a"));
  return { result, first: elements[0]!, spare: elements[1]! };
}

it("plays the buffered download and keeps only one track audible", () => {
  const { result, first, spare } = openPlayer();
  expect(spare.getAttribute("src")).toBe("blob:b");
  expect(spare.play).not.toHaveBeenCalled();
  act(() => result.current.next());
  expect(result.current.current?.id).toBe("b");
  expect(spare.paused).toBe(false);
  expect(first.paused).toBe(true);
  expect(first.getAttribute("src")).toBe("blob:c");
  act(() => result.current.toggleShuffle());
  expect(first.hasAttribute("src")).toBe(false);
  expect(spare.paused).toBe(false);
});

it("reuses the original audio element if a WebView blocks the prepared element", async () => {
  const { result, first, spare } = openPlayer();
  vi.mocked(spare.play).mockRejectedValueOnce(
    new DOMException("Activation required", "NotAllowedError"),
  );
  await act(async () => result.current.next());
  expect(first.getAttribute("src")).toBe("blob:b");
  expect(first.paused).toBe(false);
  expect(spare.paused).toBe(true);
  expect(result.current.error).toBeNull();
});
