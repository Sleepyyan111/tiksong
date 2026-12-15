import { expect, it } from "vitest";
import { importHandoff } from "../lib/import-handoff";

it("keeps a public desktop song link through sign-in", () => {
  for (const url of ["https://soundcloud.com/forss/flickermood", "https://on.soundcloud.com/example"])
    expect(importHandoff({ url })).toEqual({ url });
});

it("discards private or unrelated return destinations", () => {
  for (const url of [null, ["anything"], "/import", "https://soundcloud.com.example.org/user/track",
    "https://soundcloud.com/user/song?secret_token=private", "https://soundcloud.com/user/song/s-private",
    "https://user@soundcloud.com/forss/flickermood", "https://soundcloud.com/discover/music"])
    expect(importHandoff({ url })).toEqual({});
});
