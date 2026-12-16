import { describe, it, expect, vi, afterEach } from "vitest";
import { fromJSON, toCrossJSONAsync } from "seroval";
import { matches, emptyCatalog, readCatalog } from "../mobile/native-catalog";
import { importLink } from "../mobile/native-import";

vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: "test-access" } } }) },
  },
}));

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("native iPhone library", () => {
  it("finds titles and artists with accents, extra spaces, or reversed search terms", () => {
    expect(matches("Café Lights — The Weeknd", "  weeknd   cafe ")).toBe(true);
    expect(matches("Night Ride", "ride night")).toBe(true);
    expect(matches("Night Ride", "ride blue")).toBe(false);
  });
  it("restores only the active account's catalog after an offline launch", () => {
    const snapshot = { tracks: [], saved: ["song-a"], lists: [] };
    localStorage.setItem("tiksong-native-library:alice", JSON.stringify(snapshot));
    expect(readCatalog("alice")).toEqual(snapshot);
    expect(readCatalog("bob")).toEqual(emptyCatalog);
    localStorage.setItem("tiksong-native-library:bob", "{");
    expect(readCatalog("bob")).toEqual(emptyCatalog);
  });
  it("submits a native import using the hosted SoundCloud function's wire format", async () => {
    const url = "https://soundcloud.com/artist/song";
    const fetch = vi.fn(async (endpoint: string, options: RequestInit) => {
      expect(endpoint).toBe(
        "https://tiksong.lovable.app/_serverFn/38ce99e9e19c208e0182136264f3d86c642af94e52f60b2a70a5d32360a5a3b9",
      );
      expect(options.headers).toMatchObject({ Authorization: "Bearer test-access" });
      expect(fromJSON(JSON.parse(String(options.body)))).toEqual({ data: { url } });
      return new Response(
        JSON.stringify(
          await toCrossJSONAsync({ result: { id: "song", duplicate: false } }, { refs: new Map() }),
        ),
      );
    });
    vi.stubGlobal("fetch", fetch);
    await expect(importLink(url)).resolves.toEqual({ id: "song", duplicate: false });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
