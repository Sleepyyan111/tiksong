import { beforeEach, expect, it, vi } from "vitest";
import { pendingPlaylistOnly, playlistOnlyIds, setPlaylistOnly } from "../mobile/saved-membership";

const storage = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), remove: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: { storage: { from: () => storage } },
}));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});

it("reads every page of the signed-in account's Saved exceptions", async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ name: "track-" + i }));
  storage.list
    .mockResolvedValueOnce({ data: first })
    .mockResolvedValueOnce({ data: [{ name: "last" }] });
  const excluded = await playlistOnlyIds("alice");
  expect([...excluded]).toEqual([...first.map((track) => track.name), "last"]);
  expect(storage.list).toHaveBeenLastCalledWith(
    "alice/playlist-only",
    expect.objectContaining({ offset: 100 }),
  );
});

it("retains a failed playlist-only choice across retries without changing another account", async () => {
  const error = new Error("Offline");
  storage.upload
    .mockResolvedValueOnce({ error })
    .mockResolvedValueOnce({ error: { statusCode: "409" } });
  await expect(setPlaylistOnly("alice", "track", true)).rejects.toBe(error);
  expect(pendingPlaylistOnly("alice", "track")).toBe(true);
  expect(pendingPlaylistOnly("bob", "track")).toBe(false);
  await setPlaylistOnly("alice", "track", true);
  expect(pendingPlaylistOnly("alice", "track")).toBe(false);
  expect(storage.upload).toHaveBeenLastCalledWith("alice/playlist-only/track", expect.any(Blob));
});

it("adds an existing playlist-only track to Saved without changing playlist entries", async () => {
  storage.remove.mockResolvedValue({ error: null });
  await setPlaylistOnly("alice", "track", false);
  expect(storage.remove).toHaveBeenCalledWith(["alice/playlist-only/track"]);
  expect(storage.upload).not.toHaveBeenCalled();
});
