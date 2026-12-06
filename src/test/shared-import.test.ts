import { describe, expect, it } from "vitest";
import { mergeSharedLinks } from "../mobile/shared-import";

describe("TikTok shares", () => {
  it("keeps arrival order and treats tracking parameters and trailing slashes as the same link", () => {
    const first = "https://vm.tiktok.com/clip";
    const second = "https://www.tiktok.com/@artist/video/1234";
    expect(mergeSharedLinks([first], [
      first + "/?_t=share", "Watch this " + second + "?lang=en", second, "HTTPS://VM.TIKTOK.COM/another/",
    ])).toEqual([first, second, "https://vm.tiktok.com/another"]);
  });
  it("keeps TikTok photo and short links and ignores unrelated shares", () => {
    expect(mergeSharedLinks([], [
      "https://tiktok.com.evil.example/@artist/video/12", "file:///anything", "https://example.com/",
      "https://www.tiktok.com/@artist/photo/123", "http://www.tiktok.com/t/ZClip/",
    ])).toEqual(["https://www.tiktok.com/@artist/photo/123", "https://www.tiktok.com/t/ZClip"]);
  });
});
