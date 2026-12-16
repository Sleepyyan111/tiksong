import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CloudSearch } from "../components/cloud-search";

const fixture = vi.hoisted(() => {
  const song = (name: string, restricted = false, embedBlocked = restricted) => ({
    url: "https://soundcloud.com/test/" + name, title: name, artist: "Tester", cover: "", duration: 80, restricted, embedBlocked,
  });
  const results = [song("stored", true), song("public"), song("embedding", false, true), song("blocked", true)];
  const library = [{ id: "saved-id", source_url: "https://m.soundcloud.com/test/stored?si=old", audioUrl: "blob:local" }];
  return { results, library, playTrack: vi.fn() };
});
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("../lib/provider-search.functions", () => ({ searchSoundCloud: vi.fn() }));
vi.mock("../lib/tracks", () => ({ tracksQuery: { queryKey: ["tracks"] } }));
vi.mock("../lib/player", () => ({ usePlayer: () => ({ current: null, playTrack: fixture.playTrack }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (opts: { queryKey: string[] }) => ({ data: opts.queryKey[0] === "tracks" ? fixture.library : fixture.results, isSuccess: true }),
}));
afterEach(cleanup);

it("plays a search queue without importing, prefers a saved copy, and keeps Add independent from embed availability", () => {
  const add = vi.fn();
  render(<CloudSearch initial="test" spotify={false} select={add}/>);
  fireEvent.click(screen.getByRole("button", { name: "Play stored" }));
  expect(fixture.playTrack).toHaveBeenCalledWith("saved-id", [
    fixture.library[0], expect.objectContaining({ source_url: fixture.results[1]!.url, soundCloudStream: true }),
  ], true);
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Play embedding" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Add embedding to a playlist" }));
  expect(add).toHaveBeenCalledWith(fixture.results[2]);
  expect(screen.getByRole("button", { name: "Add blocked to a playlist" })).toBeDisabled();
});
