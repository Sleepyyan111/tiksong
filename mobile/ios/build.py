"""Build a device IPA with Xcode, or LLVM plus an iPhoneOS SDK on another host."""
import argparse
import fnmatch
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from verify import verify

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).parent
OUT = ROOT / "dist/mobile"


def run(*args):
    subprocess.run(list(map(str, args)), check=True)

def discord_sdk_files(directory):
    root = Path(directory)
    if (root / "discord_social_sdk").is_dir():
        root = root / "discord_social_sdk"
    elif root.name == "release" and root.parent.name == "lib":
        root = root.parent.parent
    device = {}
    for bundle in (root / "lib/release").glob("*.xcframework"):
        manifest = plistlib.loads((bundle / "Info.plist").read_bytes())
        for lib in manifest["AvailableLibraries"]:
            if (lib["SupportedPlatform"] == "ios" and not lib.get("SupportedPlatformVariant")
                    and "arm64" in lib["SupportedArchitectures"]):
                path = bundle / lib["LibraryIdentifier"] / lib["LibraryPath"]
                if path.suffix == ".framework" and (path.stem == "discord_partner_sdk" or "krisp" in path.stem.lower()):
                    if path.stem in device:
                        raise ValueError(f"Multiple device copies of {path.name}. Select one SDK release.")
                    device[path.stem] = path
    if "discord_partner_sdk" not in device:
        raise ValueError("Select the extracted Discord Social SDK directory containing the iOS xcframework.")
    notices = root / "License-Notices.txt"
    if not notices.is_file():
        raise ValueError("The Discord SDK's License-Notices.txt is missing from the extracted archive.")
    return device, notices


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--identity", help="Apple signing identity in the macOS keychain")
    parser.add_argument("--profile", type=Path, help="Matching device provisioning profile")
    parser.add_argument("--share-profile", type=Path, help="Provisioning profile for the Share extension")
    parser.add_argument("--bundle-id", default="app.tiksong.player")
    parser.add_argument("--discord-sdk", default=os.environ.get("NOVA_DISCORD_SDK"),
                        help="Directory containing Discord's extracted iOS Social SDK xcframeworks")
    args = parser.parse_args()
    mac = sys.platform == "darwin"
    if bool(args.identity) != bool(args.profile) or (args.identity and not mac):
        parser.error("--identity and --profile are used together on macOS")
    if bool(args.profile) != bool(args.share_profile):
        parser.error("Provide both app and Share extension profiles for a provisioned build")
    if not args.discord_sdk:
        parser.error("Set NOVA_DISCORD_SDK or pass --discord-sdk with the extracted iOS Social SDK.")
    discord_frameworks, discord_notices = discord_sdk_files(args.discord_sdk)
    run("node", ROOT / "mobile/build-native.mjs")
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
        shutil.copyfile(discord_notices, app / "Discord-License-Notices.txt")
        framework_dir = app / "Frameworks"
        framework_dir.mkdir()
        framework_search = ["-F", str(discord_frameworks["discord_partner_sdk"].parent)]
        for name, framework in discord_frameworks.items():
            embedded = framework_dir / framework.name
            shutil.copytree(framework, embedded, ignore=shutil.ignore_patterns(
                "Headers", "PrivateHeaders", "Modules", "_CodeSignature"))
            if mac:
                run("codesign", "--force", "--sign", args.identity or "-", embedded)
            else:
                run(os.environ.get("RCODESIGN", "rcodesign"), "sign", "--timestamp-url", "none", embedded)
        extension = app / "PlugIns/TikSongShare.appex"
        extension.mkdir(parents=True)
        share_info = plistlib.loads((SRC / "Share-Info.plist").read_bytes())
        share_info.update(CFBundleIdentifier=args.bundle_id + ".Share",
                          CFBundleVersion=info["CFBundleVersion"], CFBundleShortVersionString=release["version"])
        (extension / "Info.plist").write_bytes(plistlib.dumps(share_info))
        shutil.copyfile(OUT / "device.html", app / "device.html")
        callback = (ROOT / "mobile/auth-return.html").read_text(encoding="utf-8")
        (app / "auth-return.html").write_text(callback.replace("{{APP_NAME}}", info["CFBundleDisplayName"]), encoding="utf-8")
        shutil.copyfile(SRC / "Fonts/Manrope.ttf", app / "Manrope.ttf")
        shutil.copyfile(SRC / "Fonts/OFL.txt", app / "Manrope-License.txt")
        icons = SRC / "Icons"
        for name in ("Icon60@2x", "Icon60@3x", "Icon76", "Icon76@2x", "Icon83.5@2x"):
            shutil.copyfile(icons / "Home" / (name + ".png"), app / (name + ".png"))
        shutil.copytree(icons / "Outline", app / "Outline")
        shutil.copyfile(icons / "Lucide-LICENSE.txt", app / "Lucide-LICENSE.txt")
        targets = [
            (extension, "TikSongShare", ["ShareViewController", "ShareInbox"], ["UIKit", "Foundation"], args.share_profile),
            (app, "TikSong", ["TikSong", "BrowserLogin", "ShareInbox", "TrackLinks", "NativeLibrary", "ClassicStyle", "Preferences", "NativeAudio", "StaffDashboard"],
             ["UIKit", "Foundation", "WebKit", "MediaPlayer", "AVFoundation", "AVKit", "CoreMedia", "AVFAudio", "QuartzCore", "CoreGraphics", "CoreText", "PhotosUI", "SafariServices", "Security"], args.profile),
        ]
        for bundle, executable, sources, libraries, profile_path in targets:
            share = bundle == extension
            frameworks = [arg for library in libraries for arg in ("-framework", library)]
            if not share:
                frameworks += [*framework_search, "-framework", "discord_partner_sdk", "-lc++"]
            entitlements = {"com.apple.security.application-groups": ["group.app.tiksong.player"]}
            ent = work / (executable + "-entitlements.plist")
            if profile_path:
                profile = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", profile_path]))
                identifier = profile["ApplicationIdentifierPrefix"][0] + "." + (share_info if share else info)["CFBundleIdentifier"]
                allowed = profile["Entitlements"]
                if not fnmatch.fnmatchcase(identifier, allowed["application-identifier"]) or not any(
                    fnmatch.fnmatchcase("group.app.tiksong.player", group) for group in allowed.get("com.apple.security.application-groups", [])
                ):
                    raise ValueError(f"The profile must cover {identifier} and the TikSong app group")
                entitlements.update({"application-identifier": identifier,
                                     "com.apple.developer.team-identifier": profile["TeamIdentifier"][0],
                                     "get-task-allow": allowed.get("get-task-allow", False)})
                shutil.copyfile(profile_path, bundle / "embedded.mobileprovision")
            ent.write_bytes(plistlib.dumps(entitlements))
            flags = ["-target", "arm64-apple-ios16.4", "-fobjc-arc", "-fblocks", "-Os"]
            if share:
                flags.append("-fapplication-extension")
            if mac:
                extra = []
                if not share:
                    obj = work / "DiscordPresence.o"
                    run("xcrun", "--sdk", "iphoneos", "clang++", *flags, "-std=c++17", *framework_search,
                        "-c", SRC / "DiscordPresence.mm", "-o", obj)
                    extra = [obj, "-Wl,-rpath,@executable_path/Frameworks", "-Wl,-rpath,/usr/lib/swift"]
                run("xcrun", "--sdk", "iphoneos", "clang", *flags, *(SRC / (n + ".m") for n in sources), *extra, *frameworks,
                    *(["-Wl,-e,_NSExtensionMain", "-lextension"] if share else []), "-o", bundle / executable)
                run("codesign", "--force", "--sign", args.identity or "-", "--entitlements", ent,
                    "--generate-entitlement-der", bundle)
                run("codesign", "--verify", "--strict", bundle)
            else:
                sdk = Path(os.environ["IPHONEOS_SDK"])
                version = plistlib.loads((sdk / "SDKSettings.plist").read_bytes())["Version"]
                objects = []
                for source in sources:
                    obj = work / (source + ".o")
                    run(os.environ.get("CLANG", "clang"), *flags, "-isysroot", sdk,
                        "-c", SRC / (source + ".m"), "-o", obj)
                    objects.append(obj)
                if not share:
                    obj = work / "DiscordPresence.o"
                    run(os.environ.get("CLANG", "clang"), *flags, "-std=c++17", "-isysroot", sdk,
                        "-nostdinc++", "-isystem", sdk / "usr/include/c++/v1", *framework_search,
                        "-c", SRC / "DiscordPresence.mm", "-o", obj)
                    objects += [obj, "-rpath", "@executable_path/Frameworks", "-rpath", "/usr/lib/swift"]
                run(os.environ.get("LLD", "ld.lld"), "-flavor", "darwin", "-arch", "arm64", "-platform_version",
                    "ios", "16.4", version, "-syslibroot", sdk, "-o", bundle / executable, *objects, *frameworks,
                    *(["-e", "_NSExtensionMain", "-application_extension"] if share else []),
                    "-lobjc", "-lSystem", "-adhoc_codesign", "-dead_strip")
                subprocess.run([os.environ.get("RCODESIGN", "rcodesign"), "sign", "--timestamp-url", "none",
                                "--entitlements-xml-file", ent.name,
                                *([] if share else ["--exclude", "PlugIns/TikSongShare.appex",
                                                   "--exclude", "Frameworks/*.framework"]),
                                str(bundle)], cwd=work, check=True)
        name = "Nova.ipa" if args.profile else "Nova-resign.ipa"
        with zipfile.ZipFile(work / name, "w") as archive:
            for entry in app.rglob("*"):
                if entry.is_file():
                    item = zipfile.ZipInfo.from_file(entry, entry.relative_to(work).as_posix())
                    item.create_system = 3
                    executable = entry.name in {"TikSong", "TikSongShare", *discord_frameworks}
                    item.external_attr = (0o100755 if executable else 0o100644) << 16
                    archive.writestr(item, entry.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        verify(work / name)
        shutil.copyfile(work / name, OUT / name)
        print(OUT / name)


if __name__ == "__main__":
    main()
