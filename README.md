# Nova for iOS

Nova is the iPhone and iPad app for the TikSong library. It plays the sounds you save from TikTok and SoundCloud.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://tiksong.lovable.app

## Nova for iPhone and iPad

Music keeps playing when you leave Nova or lock the screen. A temporary audio interruption can pause the current song. Playback resumes when the system gives Nova audio focus again. A manual pause stays paused. If another player takes over permanently, tap Play in Nova or the system media controls.

On iPhone, UIKit draws the library, search, playlists and player. AVPlayer plays streams and downloaded files. The app keeps the existing account and download store when installed over the previous version using the same signing identity.

**Song** opens your playlists in the 1.11.0 layout. Search at the top finds songs, artists and playlists. Signed-in listeners can also find public TikTok and SoundCloud songs imported by anyone, including songs only in Saved. These results use the public source and omit the saving account and private playlist memberships. Tap a result to add it to your own **Saved** playlist. After syncing, the same library opens offline. Songs without downloads stay visible in grey, and playlist playback skips them. Use the download button beside a song or between **Play** and **Shuffle** to download a playlist.

Paste a TikTok, SoundCloud or Spotify track link in **Import** or share it to Nova on iPhone. Choose a playlist or create one. For Spotify and SoundCloud uploads that can't be saved as audio, **Choose a version** offers the original link and searches for other recordings. Check the artist and duration before picking a recording to play in Nova. Nova never substitutes another upload automatically.

Original links open in Spotify or SoundCloud and need a connection. They sync privately to your Nova account and stay private even in a public playlist. The audio queue and offline downloads skip these links. Spotify links support individual tracks only.

**Profile → Settings** includes cover-matched colors and the playback fade. Android 1.11.0 remains available as a separate download.

The iPhone and iPad package is `dist/mobile/Nova-resign.ipa` (iOS/iPadOS 16.4 or later). It contains an ARM64 device executable. Sign it for your device using your Apple account. On Windows, AltServer supports selecting a local IPA from its **Sideload .ipa** menu while holding Shift. [AltServer setup](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows) · [IPA sideloading](https://faq.altstore.io/release-notes/altserver)

### Get mobile updates

The mobile library checks GitHub Releases on launch, on return to the foreground and after reconnecting, up to once every six hours after a successful check. **Settings → Check for updates** checks immediately. Playback works while GitHub is unreachable.

- **Android** — Install the APK once. Tap **Update** when a new release appears. TikSong verifies the package identifier, version and signing certificate, then Android asks you to confirm installation. Install over the existing app to keep downloads. [Latest APK](https://github.com/Sleepyyan111/tiksong/releases/download/v1.11.0/TikSong.apk)
- **iPhone and iPad** — In AltStore Classic, add the Nova source under **Sources** and install Nova from it using your usual signing account. AltStore detects newer versions and handles signing and installation. The same source is available from Nova’s settings. [AltStore source URL](https://github.com/Sleepyyan111/tiksong/releases/latest/download/altstore.json)

### Build a mobile release

Run `bun install --frozen-lockfile` from the project root. Both packaging scripts rebuild the player with Node and Vite. Each takes Python 3 and writes to `dist/mobile`.

For either iOS build, download the standalone Discord Social SDK from the [Developer Portal](https://discord.com/developers/applications/1581002436875653192/social-sdk/downloads), extract the archive, and point `NOVA_DISCORD_SDK` at the extracted directory. Nova 2.7.0 uses SDK 1.11.25595.

- **Android** — Set `ANDROID_HOME` to an Android SDK installation containing platform 36 or newer and Build Tools. Set `JAVA_HOME` to a JDK (tested with 21), then run `python mobile/android/build.py`. The first build creates a signing key and its password under `~/.tiksong/android/`. Keep a private backup of both files to sign compatible updates.
- **iOS on macOS** — With Xcode selected, run `python3 mobile/ios/build.py` for a re-signable IPA. For a device-provisioned IPA, supply `--identity "Apple Development: …" --profile /path/to/app.mobileprovision --share-profile /path/to/share.mobileprovision --bundle-id your.registered.app.id`. Both profiles must include the target device and the group `group.app.tiksong.player`. The extension uses the app bundle identifier followed by `.Share`.
- **iOS cross-build** — Set `IPHONEOS_SDK` to an iPhoneOS SDK (tested with 16.5), `CLANG` and `LLD` to LLVM executables with Darwin support, and `RCODESIGN` to the apple-codesign executable. Run `python mobile/ios/build.py`. The script verifies the executable page hashes and bundled resources before writing the IPA.

For each release, increase both fields in `mobile/version.json` before building. Run `python mobile/release-feed.py` after packaging to generate the AltStore source and its icon. Tag the matching source commit as `v<version>`. Create a draft GitHub Release for that tag, attach `Nova-resign.ipa`, its `TikSong-resign.ipa` compatibility copy, `Nova.png` and `altstore.json` from `dist/mobile`, then publish it as the latest stable release. Include `TikSong.apk` when shipping an Android build.

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6c1c135c-ef0f-41a8-a607-9b054e72032f).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
