"""Prepare an AltStore Classic source from the actual release IPA in dist/mobile."""
import datetime
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
from urllib.error import HTTPError
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/mobile"
REPO = "https://github.com/Sleepyyan111/tiksong"
SOURCE = REPO + "/releases/latest/download/altstore.json"
BUNDLE = "app.tiksong.player"


def previous_versions():
    try:
        with urlopen(SOURCE, timeout=15) as response:
            feed = json.load(response)
    except HTTPError as exc:
        if exc.code == 404:
            return []
        raise
    app = next(app for app in feed["apps"] if app["bundleIdentifier"] == BUNDLE)
    return app["versions"]


def main():
    release = json.loads((ROOT / "mobile/version.json").read_text())
    ipa = OUT / "Nova-resign.ipa"
    with zipfile.ZipFile(ipa) as archive:
        info = plistlib.loads(archive.read("Payload/TikSong.app/Info.plist"))
        icon = archive.read("Payload/TikSong.app/Icon60@3x.png")
    version = info["CFBundleShortVersionString"]
    if (version != release["version"] or info["CFBundleVersion"] != str(release["build"])
            or info["CFBundleIdentifier"] != BUNDLE):
        raise ValueError("The IPA does not match the mobile release version and identifier")
    url = f"{REPO}/releases/download/v{version}/"
    old = previous_versions()
    entry = {
        "version": version, "buildVersion": info["CFBundleVersion"],
        "date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "minOSVersion": info["MinimumOSVersion"], "downloadURL": url + ipa.name,
        "size": ipa.stat().st_size, "sha256": hashlib.sha256(ipa.read_bytes()).hexdigest(),
    }
    if any(v["version"] != version and int(v["buildVersion"]) >= release["build"] for v in old):
        raise ValueError("Increase the build number before preparing a new release")
    app = {
        "name": info["CFBundleDisplayName"], "bundleIdentifier": BUNDLE, "developerName": "Sleepyyan111",
        "localizedDescription": "Save music to your device and listen offline with cover-matched playback controls.",
        "iconURL": url + "Nova.png", "category": "entertainment",
        "versions": [entry, *(v for v in old if v["version"] != version)],
        "appPermissions": {"entitlements": ["com.apple.security.application-groups"], "privacy": {}},
    }
    feed = {"name": info["CFBundleDisplayName"], "identifier": "app.tiksong.source", "sourceURL": SOURCE,
            "website": REPO, "apps": [app], "news": []}
    # Earlier installs look for this exact asset name before offering the update.
    shutil.copyfile(ipa, OUT / "TikSong-resign.ipa")
    (OUT / "Nova.png").write_bytes(icon)
    (OUT / "altstore.json").write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
    print(OUT / "altstore.json")


if __name__ == "__main__":
    main()
