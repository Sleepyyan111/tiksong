import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { extractSpotifyUrl, extractSoundCloudUrl } from "../lib/tiktok-url";
import { parseMusicLink, rankVersions, useVersions, versionQuery } from "../mobile/music-links";
import { readSoundCloudResults } from "../mobile/soundcloud-search";
import { mergeLinks } from "../mobile/linked-songs";
import { importLink } from "../mobile/native-import";
import { toCrossJSONAsync } from "seroval";

vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: "test-only" } } }) },
  },
}));
const id = "4cOdK2wGLETKBW3PvgPWqT",
  spotify = "https://open.spotify.com/track/" + id;
const sc = "https://soundcloud.com/kittyray/thanks-kathryn-obvious";
const original = parseMusicLink({
  title: "Thanks Kathryn Obvious",
  artist: "Kitty Ray",
  url: sc,
  duration: 152,
  restricted: true,
});
const markup = (hits: string[][]) =>
  '<main data-testid="tabs-panel-Tracks">' +
  hits
    .map(
      ([path, artist, clock]) =>
        '<a data-testid="cell-entity-link" aria-label="Thanks Kathryn Obvious" href="/' +
        path +
        '/thanks-kathryn-obvious"><div class="x_CellSubtitle">' +
        artist +
        '</div><div class="x_MetadataLabel">' +
        clock +
        "</div></a>",
    )
    .join("") +
  "</main>";
afterEach(() => vi.unstubAllGlobals());
describe("Provider links", () => {
  it("normalizes Spotify share text, URI, locale, embed and short links", () => {
    for (const s of [
      "spotify:track:" + id,
      "A song: " + spotify + "?si=a",
      spotify.replace("/track/", "/intl-de/track/") + "/",
      spotify.replace("/track/", "/embed/track/"),
    ])
      expect(extractSpotifyUrl(s)).toBe(spotify);
    expect(extractSpotifyUrl("https://spotify.link/abc123?si=x")).toBe(
      "https://spotify.link/abc123",
    );
    for (const s of [
      spotify.replace("/track/", "/album/"),
      spotify.replace("spotify.com", "spotify.com.example.com"),
      spotify + "1",
      spotify + "/abc",
      spotify.replace("/track/", "/playlist/"),
    ])
      expect(extractSpotifyUrl(s)).toBeNull();
  });
  it("normalizes SoundCloud URLs without losing the selected upload", () => {
    expect(
      extractSoundCloudUrl("Listen " + sc.replace("//soundcloud", "//m.soundcloud") + "/?si=test"),
    ).toBe(sc);
    expect(extractSoundCloudUrl(sc + "#t=20")).toBe(sc);
    expect(extractSoundCloudUrl("https://on.soundcloud.com/abc12?utm_source=clipboard")).toBe(
      "https://on.soundcloud.com/abc12",
    );
    for (const input of [
      sc + "/s-private",
      sc + "?secret_token=private",
      "https://soundcloud.com/artist/sets/album",
      "https://soundcloud.com/search/sounds?q=abc",
    ])
      expect(extractSoundCloudUrl(input)).toBeNull();
  });
  it("reads Spotify display metadata without using preview audio as a song", () => {
    const song = parseMusicLink({
      url: spotify,
      meta: '<meta property="og:title" content="One &amp; Two"><meta property="og:description" content="An Artist · Album · Song · 2026"><meta property="og:image" content="https://i.scdn.co/image/test"><meta property="og:audio" content="preview">',
    });
    expect(song).toMatchObject({
      title: "One & Two",
      artist: "An Artist",
      coverUrl: "https://i.scdn.co/image/test",
    });
    expect(versionQuery(song)).toBe("One & Two An Artist");
    expect(song).not.toHaveProperty("audioUrl");
  });
  it("does not suggest the same upload and ranks full length versions above clips", () => {
    const hits = readSoundCloudResults(
      markup([
        ["kittyray", "Kitty Ray", "2:31"],
        ["clip", "Clip", "0:31"],
        ["sunshinekathryn", "Another upload", "2:32"],
      ]),
    );
    const ranked = rankVersions(original, hits);
    expect(ranked.map((t) => t.duration)).toEqual([152, 31]);
    expect(ranked[0]?.url).toContain("sunshinekathryn");
    expect(versionQuery(original)).toBe("Thanks Kathryn Obvious");
  });
  it("removes preview-only versions and highlights public download availability", async () => {
    const hits = readSoundCloudResults(
      markup([
        ["one", "First", "2:32"],
        ["two", "Second", "2:32"],
        ["three", "Third", "2:32"],
      ]),
    );
    const postMessage = vi.fn(async ({ url }) => ({
      url,
      title: "Song",
      restricted: url.includes("/one/"),
      downloadable: url.includes("/three/"),
    }));
    vi.stubGlobal("webkit", { messageHandlers: { novaTrackLink: { postMessage } } });
    const hook = renderHook(() => useVersions(original, hits));
    await waitFor(() =>
      expect(hook.result.current?.map((h) => h.artist)).toEqual(["Third", "Second"]),
    );
    hook.unmount();
  });
  it("only attaches private links to the selected owned playlist and never queues them as audio", () => {
    const lists = ["saved", "mine", "public"].map((id) => ({
      id,
      name: id,
      own: id !== "public",
      track_ids: [] as string[],
    }));
    const tracks = new Map();
    mergeLinks(
      lists,
      tracks,
      ["mine", "public"].map((playlist) => ({ ...original, playlist, id: "link-test" })),
    );
    expect(lists.map((p) => p.track_ids)).toEqual([[], ["link-test"], []]);
    expect(tracks.get("link-test").audioUrl).toBeUndefined();
  });
  it("retries a temporary server error just once and keeps the returned ID", async () => {
    const response = await toCrossJSONAsync(
      { result: { id: "track", duplicate: true } },
      { refs: new Map() },
    );
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json(response));
    vi.stubGlobal("fetch", fetch);
    await expect(importLink(sc)).resolves.toEqual({ id: "track", duplicate: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does not retry rate limits or send Spotify links to the audio importer", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    await expect(importLink(sc)).rejects.toThrow(/Too many imports/);
    await expect(importLink(spotify)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
