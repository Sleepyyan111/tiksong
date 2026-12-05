"""Build a device IPA with Xcode, or LLVM plus an iPhoneOS SDK on another host."""
import argparse
import fnmatch
import json
import os
from pathlib import Path
import plistlib
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
import zlib
from verify import verify

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).parent
OUT = ROOT / "dist/mobile"


def icon(size):
    """Render the Android launcher's five rounded waveform bars into an opaque PNG."""
    data = bytearray()
    for row in range(size):
        data.append(0)
        y = (row + 0.5) * 108 / size
        for col in range(size):
            x = (col + 0.5) * 108 / size
            d = min(((x - mid) ** 2 + max(low - y, y - high, 0) ** 2) ** 0.5
                    for mid, low, high in [(24,49,59),(39,36,72),(54,24,84),(69,39,69),(84,48,60)])
            alpha = max(0, min(1, (4 - d) * size / 108 + 0.5))
            data.extend(round(bg + (fg - bg) * alpha) for bg, fg in zip((37,30,37), (244,174,152)))
    def chunk(tag, payload):
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(data)) + chunk(b"IEND", b""))


def run(*args):
    subprocess.run(list(map(str, args)), check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--identity", help="Apple signing identity in the macOS keychain")
    parser.add_argument("--profile", type=Path, help="Matching device provisioning profile")
    parser.add_argument("--bundle-id", default="app.tiksong.player")
    args = parser.parse_args()
    mac = sys.platform == "darwin"
    if bool(args.identity) != bool(args.profile) or (args.identity and not mac):
        parser.error("--identity and --profile are used together on macOS")
    run("node", ROOT / "mobile/build-ui.mjs")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        app = work / "Payload/TikSong.app"
        app.mkdir(parents=True)
        info = plistlib.loads((SRC / "Info.plist").read_bytes())
        info["CFBundleIdentifier"] = args.bundle_id
        release = json.loads((ROOT / "mobile/version.json").read_text())
        info["CFBundleShortVersionString"] = release["version"]
        info["CFBundleVersion"] = str(release["build"])
        (app / "Info.plist").write_bytes(plistlib.dumps(info))
        shutil.copyfile(OUT / "device.html", app / "device.html")
        shutil.copyfile(OUT / "online-theme.js", app / "online-theme.js")
        shutil.copyfile(OUT / "early-styles.js", app / "early-styles.js")
        shutil.copyfile(OUT / "login.html", app / "login.html")
        shutil.copyfile(ROOT / "mobile/auth-return.html", app / "auth-return.html")
        for name, size in [("Icon60@2x",120),("Icon60@3x",180),("Icon76",76),("Icon76@2x",152),("Icon83.5@2x",167)]:
            (app / (name + ".png")).write_bytes(icon(size))
        frameworks = [arg for framework in ("UIKit", "Foundation", "WebKit", "AVFAudio", "CoreGraphics", "SafariServices")
                      for arg in ("-framework", framework)]
        if mac:
            run("xcrun", "--sdk", "iphoneos", "clang", "-target", "arm64-apple-ios16.4", "-fobjc-arc",
                "-fblocks", "-Os", SRC / "TikSong.m", SRC / "BrowserLogin.m", *frameworks, "-o", app / "TikSong")
            sign = ["codesign", "--force", "--sign", args.identity or "-"]
            if args.profile:
                profile = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", args.profile]))
                prefix = profile["ApplicationIdentifierPrefix"][0]
                identifier = prefix + "." + args.bundle_id
                allowed = profile["Entitlements"]
                if not fnmatch.fnmatchcase(identifier, allowed["application-identifier"]):
                    raise ValueError("The provisioning profile does not cover this bundle identifier")
                entitlements = {"application-identifier": identifier,
                                "com.apple.developer.team-identifier": profile["TeamIdentifier"][0],
                                "get-task-allow": allowed.get("get-task-allow", False)}
                ent = work / "entitlements.plist"
                ent.write_bytes(plistlib.dumps(entitlements))
                shutil.copyfile(args.profile, app / "embedded.mobileprovision")
                sign += ["--entitlements", ent, "--generate-entitlement-der"]
            run(*sign, app)
            run("codesign", "--verify", "--strict", app)
        else:
            sdk = Path(os.environ["IPHONEOS_SDK"])
            version = plistlib.loads((sdk / "SDKSettings.plist").read_bytes())["Version"]
            objects = []
            for name in ("TikSong", "BrowserLogin"):
                obj = work / (name + ".o")
                run(os.environ.get("CLANG", "clang"), "-target", "arm64-apple-ios16.4", "-isysroot", sdk,
                    "-fobjc-arc", "-fblocks", "-Os", "-c", SRC / (name + ".m"), "-o", obj)
                objects.append(obj)
            run(os.environ.get("LLD", "ld.lld"), "-flavor", "darwin", "-arch", "arm64", "-platform_version",
                "ios", "16.4", version, "-syslibroot", sdk, "-o", app / "TikSong", *objects,
                *frameworks, "-lobjc", "-lSystem", "-adhoc_codesign", "-dead_strip")
            signer = os.environ.get("RCODESIGN", "rcodesign")
            run(signer, "sign", "--timestamp-url", "none", app)
        name = "TikSong.ipa" if args.profile else "TikSong-resign.ipa"
        with zipfile.ZipFile(work / name, "w") as archive:
            for entry in app.rglob("*"):
                if entry.is_file():
                    item = zipfile.ZipInfo.from_file(entry, entry.relative_to(work).as_posix())
                    item.create_system = 3
                    item.external_attr = (0o100755 if entry.name == "TikSong" else 0o100644) << 16
                    archive.writestr(item, entry.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        verify(work / name)
        shutil.copyfile(work / name, OUT / name)
        print(OUT / name)


if __name__ == "__main__":
    main()
