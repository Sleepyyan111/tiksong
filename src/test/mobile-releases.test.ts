import { describe, expect, it } from "vitest";
import {
  assetURL,
  availableVersion,
  installedVersion,
  newerVersion,
  repository,
} from "../mobile/releases";

describe("mobile releases", () => {
  const version = "20.10.0";
  const apk = { state: "uploaded", browser_download_url: assetURL(version, "android") };
  const ipa = { state: "uploaded", browser_download_url: assetURL(version, "ios") };
  const feed = {
    state: "uploaded",
    browser_download_url: repository + "/releases/download/v" + version + "/altstore.json",
  };
  const release = { tag_name: "v" + version, assets: [apk, ipa, feed] };
  it("orders numeric stable release versions and excludes equal and older versions", () => {
    expect(newerVersion("1.10.1", "1.9.9")).toBe(true);
    for (const candidate of ["1.9.9", "1.0.0", "1.10.0-beta", "01.10.0", "1.10", "../v2.0.0"]) {
      expect(newerVersion(candidate, "1.9.9")).toBe(false);
    }
    expect(newerVersion(installedVersion)).toBe(false);
  });
  it("offers the uploaded package from the stable release for this platform", () => {
    expect(availableVersion(release, "android")).toBe(version);
    expect(availableVersion(release, "ios")).toBe(version);
    expect(availableVersion({ ...release, assets: [ipa] }, "ios")).toBeNull();
    expect(availableVersion({ ...release, prerelease: true }, "android")).toBeNull();
    expect(availableVersion({ ...release, draft: true }, "android")).toBeNull();
    expect(
      availableVersion({ ...release, assets: [{ ...apk, state: "new" }] }, "android"),
    ).toBeNull();
    expect(
      availableVersion(
        {
          ...release,
          assets: [{ ...apk, browser_download_url: "https://example.org/TikSong.apk" }],
        },
        "android",
      ),
    ).toBeNull();
  });
});
