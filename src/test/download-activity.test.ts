import { expect, it } from "vitest";
import { downloadActivity, playlistAvailability } from "../mobile/download-activity";
import type { DlJob } from "../lib/downloads";

const batch = { playlist: "Night Drive", ids: ["a", "b", "c"] };
const job = (status: DlJob["status"], progress = 0): DlJob => ({
  track: {} as DlJob["track"],
  status,
  progress,
});

const catalog = new Map([
  ["one", { duration: 60 }],
  ["two", { duration: 120 }],
  ["link-external", { duration: 600 }],
]);

it("reports local audio separately from external links and missing playlist members", () => {
  const ids = ["one", "two", "link-external", "removed"];
  const copies = new Set(["one", "removed", "link-external"]);
  expect(playlistAvailability(ids, catalog, copies)).toMatchObject({
    tracks: 2,
    downloaded: 1,
    complete: false,
    detail: "2 tracks · 3 min · 1 link",
    listing: "1 of 2 downloaded · 1 link",
  });
  copies.add("two");
  expect(playlistAvailability(ids, catalog, copies)).toMatchObject({
    downloaded: 2,
    complete: true,
  });
});

it("does not mark empty or link-only playlists downloaded", () => {
  const copies = new Set<string>();
  expect(playlistAvailability([], catalog, copies)).toMatchObject({
    complete: false,
    listing: "0 tracks",
  });
  expect(playlistAvailability(["link-external"], catalog, copies)).toMatchObject({
    complete: false,
    listing: "1 link · Online only",
  });
  expect(playlistAvailability(["one"], catalog, copies)).toMatchObject({
    complete: false,
    listing: "1 track · 0 downloaded",
  });
});

it("counts only this batch and keeps progress below completion until the write finishes", () => {
  const jobs = {
    a: job("done", 1),
    b: job("downloading", 0.5),
    c: job("queued"),
    old: job("error"),
  };
  expect(downloadActivity(batch, jobs)).toEqual({
    text: "Downloading Night Drive",
    detail: "1 of 3",
    progress: 0.5,
    active: true,
  });
  const single = { ids: ["b"] };
  jobs.b.progress = 1;
  expect(downloadActivity(single, jobs)).toMatchObject({ active: true, detail: "99%" });
  jobs.b = job("done", 1);
  expect(downloadActivity(single, jobs)).toMatchObject({ active: false, progress: 1 });
});

it("distinguishes cancellation and partial failure from a finished playlist", () => {
  const done = job("done", 1);
  const jobs = { a: done, b: done };
  expect(downloadActivity(batch, jobs)).toMatchObject({
    text: "Download cancelled",
    active: false,
  });
  expect(downloadActivity(batch, { ...jobs, c: job("error") })).toMatchObject({
    text: "1 download failed",
    detail: "2 of 3",
    active: false,
  });
  expect(downloadActivity(batch, { ...jobs, c: done })).toMatchObject({
    text: "Playlist downloaded",
    progress: 1,
    active: false,
  });
});
