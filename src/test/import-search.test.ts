import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogSource, searchImports } from "../lib/import-search.server";

const db = vi.hoisted(() => ({ user: vi.fn(), ban: vi.fn(), from: vi.fn() }));
vi.mock("../integrations/supabase/client.server", () => ({
  supabaseAdmin: { auth: { getUser: db.user }, rpc: db.ban, from: db.from },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const get = (auth = true) =>
  searchImports(
    new Request("https://tiksong.lovable.app/api/music/search?q=night", {
      headers: auth ? { Authorization: "Bearer fixture" } : {},
    }),
  );
describe("public import catalog", () => {
  it("drops tracking parameters and rejects secret SoundCloud shares and non-provider links", () => {
    expect(
      catalogSource("https://www.tiktok.com/@artist/video/12345?share_user_id=private"),
    ).toEqual({ provider: "TikTok", url: "https://www.tiktok.com/@artist/video/12345" });
    for (const link of [
      "https://soundcloud.com/artist/song/s-secret",
      "https://soundcloud.com/artist/song?secret_token=s-abc",
      "https://tiktok.com.example/a",
      "file:///tmp/song",
    ])
      expect(catalogSource(link)).toBeNull();
  });
  it("requires a signed-in, unbanned listener before reading any imports", async () => {
    expect((await get(false)).status).toBe(401);
    db.user.mockResolvedValue({ data: { user: { id: "listener" } } });
    db.ban.mockResolvedValue({ data: true });
    expect((await get()).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
  });
  it("returns a public song saved only by another account without returning who saved it", async () => {
    db.user.mockResolvedValue({ data: { user: { id: "listener" } } });
    db.ban.mockResolvedValue({ data: false });
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi
        .fn()
        .mockResolvedValue({
          data: [
            {
              source_url: "https://soundcloud.com/musician/night",
              user_id: "other-saver",
              id: "private-row",
            },
            { source_url: "https://soundcloud.com/musician/night?utm_source=share" },
            { source_url: "https://soundcloud.com/musician/unavailable" },
            { source_url: "https://soundcloud.com/musician/private/s-secret" },
          ],
        }),
    };
    db.from.mockReturnValue(query);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("unavailable")
          ? new Response(null, { status: 404 })
          : Response.json({ title: "Night by Musician", author_name: "Musician" }),
      ),
    );
    expect(await (await get()).json()).toEqual({
      songs: [
        {
          title: "Night",
          artist: "Musician",
          provider: "SoundCloud",
          source: "https://soundcloud.com/musician/night",
        },
      ],
      next: null,
    });
    expect(db.from).toHaveBeenCalledExactlyOnceWith("tracks");
    expect(query.select).toHaveBeenCalledWith("source_url");
    expect(query.eq).toHaveBeenCalledWith("removed", false);
  });
});
