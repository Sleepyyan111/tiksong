"""On a Mac with a booted iPhone simulator, run python3 mobile/ios/tests/run-row-tests.py."""
import argparse
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import tempfile
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", default="booted", help="Booted iPhone simulator UUID")
    device = parser.parse_args().device
    src = Path(__file__).resolve().parents[1]
    bundle_id = "app.tiksong.tests.rows"
    sources = ["tests/RowUpdates", "NativeLibrary", "Preferences", "StaffDashboard",
               "TrackLinks", "ShareInbox", "ClassicStyle", "NativeAudio"]
    frameworks = ["UIKit", "Foundation", "WebKit", "AVKit", "AVFoundation", "AVFAudio",
                  "CoreMedia", "MediaPlayer", "QuartzCore", "CoreGraphics", "CoreText", "PhotosUI"]
    simctl = ["xcrun", "simctl"]
    with tempfile.TemporaryDirectory() as work:
        app = Path(work) / "RowTests.app"
        app.mkdir()
        (app / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleExecutable": "RowTests", "CFBundleName": "RowTests",
            "CFBundleIdentifier": bundle_id, "CFBundlePackageType": "APPL",
            "CFBundleSupportedPlatforms": ["iPhoneSimulator"], "UIDeviceFamily": [1, 2],
            "CFBundleVersion": "1", "CFBundleShortVersionString": "1.0",
            "MinimumOSVersion": "16.4", "UILaunchScreen": {},
        }))
        shutil.copytree(src / "Icons/Outline", app / "Outline")
        subprocess.run(["xcrun", "--sdk", "iphonesimulator", "clang", "-target",
                        platform.machine() + "-apple-ios16.4-simulator", "-fobjc-arc", "-fblocks",
                        *(src / (s + ".m") for s in sources),
                        *(x for f in frameworks for x in ("-framework", f)),
                        "-o", app / "RowTests"], check=True)
        subprocess.run(["codesign", "--force", "--sign", "-", app], check=True)
        subprocess.run([*simctl, "install", device, app], check=True)
        container = subprocess.check_output(
            [*simctl, "get_app_container", device, bundle_id, "data"], text=True).strip()
        result = Path(container) / "Documents/result.txt"
        result.unlink(missing_ok=True)
        try:
            subprocess.run([*simctl, "launch", "--terminate-running-process", device, bundle_id], check=True)
            for _ in range(120):
                if result.exists():
                    outcome = result.read_text().strip()
                    if outcome != "PASS":
                        raise RuntimeError(outcome)
                    print("Passed keyboard dismissal, late callbacks, search changes and staff batches.")
                    return
                time.sleep(0.5)
            raise RuntimeError("The test app exited or timed out without a result.")
        finally:
            subprocess.run([*simctl, "uninstall", device, bundle_id], check=True)


if __name__ == "__main__":
    main()
