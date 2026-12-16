# Nova

Nova plays the music you save from TikTok and SoundCloud.

[Open Nova on Netlify](https://nova-music-sleepy.netlify.app) · [Open the original Nova site](https://tiksong.lovable.app)

## Web sign-in

The Netlify site uses the existing Nova account database for email and password sign-in. Its Google button opens the original Nova site, where the registered Google broker can complete sign-in. Sessions belong to the origin that completes sign-in.

To enable Google on Netlify itself, register the Netlify origin with the project's Lovable Google broker, set the Netlify build variable `VITE_GOOGLE_AUTH_MODE=broker`, and redeploy. Alternatively, configure the Google OAuth client and secret in Supabase Auth, add the Netlify URL to Supabase's allowed redirect URLs, and build with `VITE_GOOGLE_AUTH_MODE=supabase`. Store the provider secret only in the provider settings.

## Mobile downloads

Music keeps playing when you leave TikSong or lock the screen. A temporary audio interruption can pause the current song. Playback resumes when the system gives TikSong audio focus again. A manual pause stays paused. If another player takes over permanently, tap Play in TikSong or the system media controls.

TikSong opens the **Song** tab with your playlists, or the sign-in screen on a new device. **Saved** is the default playlist for every song you import. **Continue with Google** opens a system browser sign-in sheet and returns the session to TikSong. Tap the download icon beside a song to keep it on this device. When the library is unreachable, the app opens saved music automatically. Open **On this device** inside Saved to reach your offline copies. Clearing app data removes your downloads.

In TikTok, choose **Share → More → TikSong**. Android opens Import. On iPhone, tap **Done** in the share sheet, then open TikSong. Select **Preview sound → Add to Saved**. Shared links stay on the device until you finish or dismiss them, including while offline or signed out. When sideloading on iPhone, keep the TikSong Share extension enabled.

Saved music opens in an artwork grid. Use the list button beside the filters to change the layout. **Settings → Match song cover** is on by default and colors the playback controls from the selected track. Files imported in earlier versions remain available.

The Android package is `dist/mobile/TikSong.apk` (Android 8 or later with an up-to-date System WebView). Open the APK on the device to install it.

The iPhone and iPad package is `dist/mobile/TikSong-resign.ipa` (iOS/iPadOS 16.4 or later). It contains an ARM64 device executable. Sign it for your device using your Apple account. On Windows, AltServer supports selecting a local IPA from its **Sideload .ipa** menu while holding Shift. [AltServer setup](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows) · [IPA sideloading](https://faq.altstore.io/release-notes/altserver)

### Get mobile updates

The mobile library checks GitHub Releases on launch, on return to the foreground and after reconnecting, up to once every six hours after a successful check. **Settings → Check for updates** checks immediately. Playback works while GitHub is unreachable.

- **Android** — Install the APK once. Tap **Update** when a new release appears. TikSong verifies the package identifier, version and signing certificate, then Android asks you to confirm installation. Install over the existing app to keep downloads. [Latest APK](https://github.com/Sleepyyan111/tiksong/releases/latest/download/TikSong.apk)
- **iPhone and iPad** — In AltStore Classic, add the TikSong source under **Sources** and install TikSong from it using your usual signing account. AltStore detects newer versions and handles signing and installation. The same source is available from TikSong’s settings. [AltStore source URL](https://github.com/Sleepyyan111/tiksong/releases/latest/download/altstore.json)

### Build a mobile release

Run `bun install --frozen-lockfile` from the project root. Both packaging scripts rebuild the player with Node and Vite. Each takes Python 3 and writes to `dist/mobile`.

- **Android** — Set `ANDROID_HOME` to an Android SDK installation containing platform 36 or newer and Build Tools. Set `JAVA_HOME` to a JDK (tested with 21), then run `python mobile/android/build.py`. The first build creates a signing key and its password under `~/.tiksong/android/`. Keep a private backup of both files to sign compatible updates.
- **iOS on macOS** — With Xcode selected, run `python3 mobile/ios/build.py` for a re-signable IPA. For a device-provisioned IPA, supply `--identity "Apple Development: …" --profile /path/to/app.mobileprovision --share-profile /path/to/share.mobileprovision --bundle-id your.registered.app.id`. Both profiles must include the target device and the group `group.app.tiksong.player`. The extension uses the app bundle identifier followed by `.Share`.
- **iOS cross-build** — Set `IPHONEOS_SDK` to an iPhoneOS SDK (tested with 16.5), `CLANG` and `LLD` to LLVM executables with Darwin support, and `RCODESIGN` to the apple-codesign executable. Run `python mobile/ios/build.py`. The script verifies the executable page hashes and bundled resources before writing the IPA.

For each release, increase both fields in `mobile/version.json` before building. Run `python mobile/release-feed.py` after packaging to generate the AltStore source and its icon. Tag the matching source commit as `v<version>`. Create a draft GitHub Release for that tag, attach `TikSong.apk`, `TikSong-resign.ipa`, `TikSong.png` and `altstore.json` from `dist/mobile`, then publish it as the latest stable release.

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
