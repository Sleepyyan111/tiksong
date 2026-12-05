import release from "../../mobile/version.json";

export const installedVersion = release.version;
export const repository = "https://github.com/Sleepyyan111/tiksong";
export const latestReleaseAPI = "https://api.github.com/repos/Sleepyyan111/tiksong/releases/latest";
export const sourceURL = repository + "/releases/latest/download/altstore.json";
export const altStoreLink = "altstore-classic://source?url=" + encodeURIComponent(sourceURL);
export type Platform = "android" | "ios";

const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

export function newerVersion(candidate: string, current = installedVersion) {
  if (!versionPattern.test(candidate) || !versionPattern.test(current)) return false;
  const left = candidate.split(".").map(Number);
  const right = current.split(".").map(Number);
  const difference = left.findIndex((value, i) => value !== right[i]);
  return difference !== -1 && left[difference]! > right[difference]!;
}

export function assetURL(version: string, platform: Platform) {
  const name = platform === "android" ? "TikSong.apk" : "TikSong-resign.ipa";
  return repository + "/releases/download/v" + version + "/" + name;
}

interface GitHubAsset {
  state?: string;
  browser_download_url?: string;
}
interface GitHubRelease {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

export function availableVersion(release: GitHubRelease, platform: Platform) {
  if (release.draft || release.prerelease || !release.tag_name?.startsWith("v")) return null;
  const version = release.tag_name.slice(1);
  if (!newerVersion(version) || !Array.isArray(release.assets)) return null;
  const uploaded = (url: string) =>
    release.assets!.some(
      (asset) => asset?.state === "uploaded" && asset.browser_download_url === url,
    );
  if (!uploaded(assetURL(version, platform))) return null;
  if (
    platform === "ios" &&
    !uploaded(repository + "/releases/download/v" + version + "/altstore.json")
  )
    return null;
  return version;
}
