import { expect, it } from "vitest";
import { downloadActivity } from "../mobile/download-activity";
import type { DlJob } from "../lib/downloads";

const batch = { playlist: "Night Drive", ids: ["a", "b", "c"] };
const job = (status: DlJob["status"], progress = 0): DlJob => ({
  track: {} as DlJob["track"],
  status,
  progress,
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
