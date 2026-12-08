import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readSoundCloudResults, useSoundCloudSearch } from "../mobile/soundcloud-search";

const panel = (body: string) =>
  '<main><div data-testid="tabs-panel-Tracks">' + body + "</div></main>";
const link = (
  href: string,
  title: string,
) => `<a data-testid="cell-entity-link" href="${href}" aria-label="${title}">
  <img src="https://i1.sndcdn.com/artworks-one.jpg"><div class="Information_CellSubtitle__abc">The artist</div></a>`;

afterEach(() => vi.unstubAllGlobals());

it("reads public track results in SoundCloud order and accepts only single-track links", () => {
  const first = link("/artist/my-song", "First &amp; second");
  const html = panel(
    first +
      link("https://example.test/artist/song", "External") +
      first +
      link("/artist/sets/album", "Set") +
      link("/artist/another", "Another"),
  );
  const tracks = readSoundCloudResults(html);
  expect(tracks.map((t) => t.title)).toEqual(["First & second", "Another"]);
  expect(tracks[0]).toMatchObject({
    url: "https://soundcloud.com/artist/my-song",
    artist: "The artist",
    cover: "https://i1.sndcdn.com/artworks-one.jpg",
  });
});

it("distinguishes no matches from an unavailable or changed page", () => {
  expect(readSoundCloudResults(panel("Sorry, nothing matches your search."))).toEqual([]);
  expect(() => readSoundCloudResults("<main>Unavailable</main>")).toThrow();
  expect(() => readSoundCloudResults(panel("<h2>Unexpected page</h2>"))).toThrow();
});

it("keeps a slow earlier query or an offline transition from repopulating the list", async () => {
  let first!: (html: string) => void;
  const postMessage = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          first = resolve;
        }),
    )
    .mockResolvedValue(panel(link("/artist/fresh", "Fresh")));
  vi.stubGlobal("webkit", { messageHandlers: { novaSoundCloudSearch: { postMessage } } });
  const hook = renderHook(({ q, active }) => useSoundCloudSearch(q, active), {
    initialProps: { q: "older", active: true },
  });
  await waitFor(() => expect(postMessage).toHaveBeenCalledWith("older"));
  hook.rerender({ q: "fresh", active: true });
  await waitFor(() => expect(hook.result.current.result?.tracks[0]?.title).toBe("Fresh"));
  await act(async () => first(panel(link("/artist/older", "Older"))));
  expect(hook.result.current.result?.tracks[0]?.title).toBe("Fresh");
  hook.rerender({ q: "fresh", active: false });
  expect(hook.result.current.result).toBeUndefined();
  expect(postMessage).toHaveBeenCalledTimes(2);
});
