import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import server from "../server";

const mock = vi.hoisted(() => ({
  client: vi.fn(),
  user: vi.fn(),
  banned: vi.fn(),
  tracks: vi.fn(),
  bucket: vi.fn(),
  upload: vi.fn(),
  resolve: vi.fn(),
  audio: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mock.client }));
vi.mock("../lib/soundcloud.server", () => ({
  resolveSoundCloud: mock.resolve,
  downloadSoundCloud: mock.audio,
}));
vi.mock("../lib/error-capture", () => ({ consumeLastCapturedError: vi.fn() }));

const origin = "https://tiksong.lovable.app";
const url = "https://soundcloud.com/artist/song";
const track = {
  title: "Test song",
  artist: "Artist",
  creator: "Uploader",
  coverUrl: null,
  duration: 32,
  sourceUrl: url,
};
const query = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
  upsert: vi.fn().mockReturnThis(),
  single: vi.fn(),
};

function request(body: unknown, headers: Record<string, string> = {}, method = "POST") {
  return server.fetch(
    new Request(origin + "/api/music/soundcloud", {
      method,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: "Bearer fixture",
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
    {},
    {},
  );
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://backend.invalid");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No live network in this suite")));
  mock.client.mockReturnValue({
    auth: { getUser: mock.user },
    rpc: mock.banned,
    from: mock.tracks,
    storage: { from: mock.bucket },
  });
  mock.user.mockResolvedValue({ data: { user: { id: "listener" } } });
  mock.banned.mockResolvedValue({ data: false });
  mock.tracks.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: null });
  query.single.mockResolvedValue({ data: { id: "new-song" } });
  mock.bucket.mockReturnValue({ upload: mock.upload });
  mock.upload.mockResolvedValue({ error: null });
  mock.resolve.mockResolvedValue({ ...track, tiktokId: "sc_123" });
  mock.audio.mockResolvedValue({ bytes: new Uint8Array([1, 2]), type: "audio/mp4", ext: "m4a" });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("SoundCloud JSON route", () => {
  it("only accepts explicit signed-in requests, with no cross-site browser fallback", async () => {
    const body = { action: "import", url };
    const get = await request(undefined, {}, "GET");
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect((await request(body, { Authorization: "", Cookie: "test=1" })).status).toBe(401);
    expect((await request(body, { Origin: "https://other.invalid" })).status).toBe(403);
    expect((await request(body, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect(mock.client).not.toHaveBeenCalled();
    mock.user.mockResolvedValueOnce({ data: {}, error: { status: 401 } });
    expect((await request(body)).status).toBe(401);
    expect(mock.banned).not.toHaveBeenCalled();
    mock.banned
      .mockResolvedValueOnce({ data: true })
      .mockResolvedValueOnce({ data: null, error: {} });
    expect((await request(body)).status).toBe(403);
    expect((await request(body)).status).toBe(503);
    expect(mock.resolve).not.toHaveBeenCalled();
    expect(mock.tracks).not.toHaveBeenCalled();
  });

  it("rejects malformed, oversized, private and non-track requests before doing any work", async () => {
    for (const invalid of [
      "{",
      { action: "unknown", url },
      { action: "import", url, userId: "other" },
    ])
      expect((await request(invalid)).status).toBe(400);
    for (const invalid of [
      url + "/s-private",
      url + "?secret_token=private",
      "https://other.invalid/artist/song",
      "https://soundcloud.com/artist/sets",
      "https://soundcloud.com/search/sounds",
      "https://user@soundcloud.com/artist/song",
      "https://soundcloud.com/artist/../song",
    ])
      expect((await request({ action: "preview", url: invalid })).status).toBe(400);
    expect((await request("é".repeat(2200))).status).toBe(413);
    expect((await request("{}", { "Content-Length": "9999" })).status).toBe(413);
    expect((await request("{}", { "Content-Type": "text/plain" })).status).toBe(415);
    expect(mock.client).not.toHaveBeenCalled();
  });

  it("checks the bearer and ban, then returns only display fields on a preview", async () => {
    const response = await request(
      { action: "preview", url: "https://on.soundcloud.com/xy" },
      { Origin: origin },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ ...track, alreadyImported: false });
    expect(mock.client).toHaveBeenCalledWith(
      "https://backend.invalid",
      "sb_publishable_fixture",
      expect.objectContaining({ global: { headers: { Authorization: "Bearer fixture" } } }),
    );
    expect(mock.user).toHaveBeenCalledWith("fixture");
    expect(mock.banned).toHaveBeenCalledWith("is_banned", { _user_id: "listener" });
    expect(query.eq).toHaveBeenCalledWith("user_id", "listener");
    expect(mock.audio).not.toHaveBeenCalled();
    expect(mock.upload).not.toHaveBeenCalled();
  });

  it("reuses existing music and scopes new storage and rows to the same account", async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: { id: "existing", removed: false } });
    expect(await (await request({ action: "import", url })).json()).toEqual({
      id: "existing",
      duplicate: true,
    });
    expect(mock.upload).not.toHaveBeenCalled();
    expect(mock.audio).not.toHaveBeenCalled();
    query.maybeSingle
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { position: 9 } });
    expect(await (await request({ action: "import", url })).json()).toEqual({
      id: "new-song",
      duplicate: false,
    });
    expect(mock.bucket).toHaveBeenCalledWith("audio");
    expect(mock.upload).toHaveBeenCalledWith("listener/sc_123.m4a", new Uint8Array([1, 2]), {
      contentType: "audio/mp4",
      upsert: true,
    });
    expect(query.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "listener",
        audio_path: "listener/sc_123.m4a",
        source_url: url,
        position: 10,
      }),
      { onConflict: "user_id,tiktok_id" },
    );
  });

  it("distinguishes restrictions, rate limits and service failures without exposing raw errors", async () => {
    const payload = { action: "import", url };
    mock.audio.mockRejectedValueOnce(
      new Error("Only a preview of this track is available on SoundCloud"),
    );
    const restricted = await request(payload);
    expect(restricted.status).toBe(422);
    expect(await restricted.json()).toMatchObject({ code: "restricted" });
    expect(mock.upload).not.toHaveBeenCalled();
    mock.resolve.mockRejectedValueOnce(new Error("SoundCloud returned 429"));
    expect((await request(payload)).status).toBe(429);
    mock.upload.mockResolvedValueOnce({ error: { message: "private technical details" } });
    const failed = await request(payload);
    expect(failed.status).toBe(503);
    const error = await failed.json();
    expect(error.code).toBe("service_unavailable");
    expect(error.message).not.toContain("private technical details");
    expect(query.upsert).not.toHaveBeenCalled();
  });
});
