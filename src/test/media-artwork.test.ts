import { afterEach, expect, it, vi } from "vitest";
import { publishMediaMetadata } from "../lib/media-artwork";

function track(title: string) {
  return new MediaMetadata({ title, artwork: [{ src: "https://example.test/" + title }] });
}

function setup() {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal(
    "MediaMetadata",
    class {
      constructor(init: MediaMetadataInit) {
        Object.assign(this, init);
      }
    },
  );
  const decode = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 1600;
      naturalHeight = 1600;
      decode = decode;
      removeAttribute() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,test");
  return { write: vi.fn(), decode };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps decoding off the swipe path and reuses a lock-screen thumbnail", async () => {
  const { write, decode } = setup();
  const stage = document.createElement("div");
  stage.setAttribute("data-swipe-pending", "");
  document.body.append(stage);
  const metadata = track("first");
  const dispose = publishMediaMetadata(metadata, write);
  expect(write.mock.lastCall?.[0]).toMatchObject({ title: "first", artwork: [] });
  await vi.advanceTimersByTimeAsync(500);
  expect(decode).not.toHaveBeenCalled();
  stage.remove();
  await vi.advanceTimersByTimeAsync(85);
  const ready = write.mock.lastCall?.[0];
  expect(ready.artwork[0]).toMatchObject({ sizes: "192x192", src: "data:image/png;base64,test" });
  dispose();
  publishMediaMetadata(metadata, write)();
  expect(write.mock.lastCall?.[0]).toEqual(ready);
  expect(decode).toHaveBeenCalledTimes(1);
});

it("drops a superseded request and gives the system artwork when backgrounded", async () => {
  const { write, decode } = setup();
  const first = publishMediaMetadata(track("superseded"), write);
  first();
  const latest = track("latest");
  const dispose = publishMediaMetadata(latest, write);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.runAllTimersAsync();
  expect(write.mock.lastCall?.[0]).toBe(latest);
  expect(decode).not.toHaveBeenCalled();
  dispose();
});
