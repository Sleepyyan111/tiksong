import { expect, it } from "vitest";
import { queueNavigation } from "../mobile/queue-navigation";

const queue = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
const downloaded = ({ id }: { id: string }) => id === "b" || id === "d";

it("wraps around both ends of a playable queue", () => {
  expect(queueNavigation(queue, "a", () => true, false).neighbors).toEqual(["e", "b"]);
  expect(queueNavigation(queue, "e", () => true, false).neighbors).toEqual(["d", "a"]);
});

it("skips unavailable songs on either side of a stream when going offline", () => {
  expect(queueNavigation(queue, "a", downloaded, false)).toEqual({
    canSkip: true,
    neighbors: ["d", "b"],
  });
  expect(queueNavigation(queue, "d", downloaded, false).neighbors).toEqual(["b", "b"]);
});

it("disables skips when the only playable song is already playing or the queue is stale", () => {
  for (const id of ["a", "missing", undefined]) {
    expect(queueNavigation(queue, id, (track) => track.id === "a", false)).toEqual({
      canSkip: false,
      neighbors: [],
    });
  }
});

it("allows shuffle skips without promising a particular cover", () => {
  expect(queueNavigation(queue, "d", downloaded, true)).toEqual({ canSkip: true, neighbors: [] });
  expect(queueNavigation(queue, "d", () => false, true).canSkip).toBe(false);
});
