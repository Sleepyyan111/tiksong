import { beforeEach, expect, it, vi } from "vitest";
import { coverKey, fetchCovers, rememberCovers } from "../mobile/playlist-covers";
import type { Collection } from "../mobile/native-catalog";

const list = vi.hoisted(() => vi.fn());
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        list: (path: string, options: object) => list(bucket, path, options),
      }),
    },
  },
}));
const playlist = (id: string, ownerId: string, isPublic: boolean): Collection => ({
  id,
  name: id,
  ownerId,
  isPublic,
  own: ownerId === "me",
  track_ids: [],
});
beforeEach(() => {
  localStorage.clear();
  list.mockReset();
});

it("groups cover requests by owner and visibility, ignoring unrelated objects", async () => {
  list.mockImplementation(async (bucket: string, path: string) => ({
    data:
      bucket === "audio"
        ? [
            { name: "private_100-a.jpg" },
            { name: "private_130-c.jpg" },
            { name: "deleted_180-d.jpg" },
          ]
        : path === "artist/playlist-covers"
          ? [{ name: "shared_111-a.jpg" }]
          : [],
  }));
  const result = await fetchCovers(
    "me",
    [
      playlist("private", "me", false),
      playlist("another", "me", false),
      playlist("shared", "artist", true),
      playlist("hidden", "artist", false),
    ],
    new AbortController().signal,
  );
  expect(result).toEqual({ private: "private_130-c.jpg", shared: "shared_111-a.jpg" });
  expect(list).toHaveBeenCalledTimes(2);
  expect(list).toHaveBeenCalledWith("audio", "me/playlist-covers", expect.anything());
  expect(list).toHaveBeenCalledWith("avatars", "artist/playlist-covers", expect.anything());
  expect(coverKey(result["private"]!)).toBe("playlist-private_130-c");
});

it("keeps the last matching cover during a storage outage and respects cancellation", async () => {
  rememberCovers("me", { active: "active_100-a.jpg", deleted: "deleted_120-c.jpg" });
  list.mockResolvedValue({ error: new Error("Unavailable") });
  const request = new AbortController();
  const lists = [playlist("active", "me", false)];
  expect(await fetchCovers("me", lists, request.signal)).toEqual({ active: "active_100-a.jpg" });
  request.abort();
  await expect(fetchCovers("me", lists, request.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
});
