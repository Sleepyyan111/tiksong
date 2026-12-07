"""Build a signed TikSong APK with the Android SDK and a JDK (no Gradle daemon)."""
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).parent
WIN = os.name == "nt"
EXE = ".exe" if WIN else ""
BAT = ".bat" if WIN else ""


def version(p):
    return tuple(map(int, re.findall(r"\d+", p.name)))


def main():
    sdk = Path(os.environ["ANDROID_HOME"])
    jdk = Path(os.environ["JAVA_HOME"]) / "bin"
    build = max((p for p in (sdk / "build-tools").iterdir() if (p / ("aapt2" + EXE)).exists()), key=version)
    jar = max((sdk / "platforms").glob("android-*/android.jar"), key=lambda p: version(p.parent))
    out = ROOT / "dist/mobile"
    release = json.loads((ROOT / "mobile/version.json").read_text())
    subprocess.run(["node", "mobile/build-ui.mjs"], cwd=ROOT, check=True)
    env = dict(os.environ, PATH=str(jdk) + os.pathsep + os.environ["PATH"])

    def run(*args):
        subprocess.run(list(map(str, args)), env=env, check=True)

    keydir = Path.home() / ".tiksong/android"
    keydir.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = keydir / "tiksong.p12"
    password = keydir / "signing-password"
    if not password.exists() and not key.exists():
        with password.open("x", encoding="ascii") as f:
            f.write(secrets.token_urlsafe(36))
        password.chmod(0o600)
    if not key.exists():
        run(jdk / ("keytool" + EXE), "-genkeypair", "-noprompt", "-storetype", "PKCS12",
            "-keystore", key, "-storepass:file", password, "-alias", "tiksong",
            "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000", "-dname", "CN=TikSong Local Build")
        key.chmod(0o600)
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        classes, assets, dex = (work / v for v in ("classes", "assets", "dex"))
        for folder in (classes, assets, dex):
            folder.mkdir()
        shutil.copyfile(out / "device.html", assets / "device.html")
        shutil.copyfile(out / "online-theme.js", assets / "online-theme.js")
        shutil.copyfile(out / "early-styles.js", assets / "early-styles.js")
        shutil.copyfile(out / "login.html", assets / "login.html")
        callback = (ROOT / "mobile/auth-return.html").read_text(encoding="utf-8")
        (assets / "auth-return.html").write_text(callback.replace("{{APP_NAME}}", "TikSong"), encoding="utf-8")
        run(build / ("aapt2" + EXE), "compile", "--dir", SRC / "res", "-o", work / "res.zip")
        run(build / ("aapt2" + EXE), "link", "-o", work / "base.apk", "-I", jar,
            "--manifest", SRC / "AndroidManifest.xml", "--version-code", release["build"],
            "--version-name", release["version"], "-A", assets, work / "res.zip")
        run(jdk / ("javac" + EXE), "--release", "8", "-encoding", "UTF-8", "-classpath", jar,
            "-d", classes, *sorted(SRC.glob("*.java")))
        run(jdk / ("java" + EXE), "-cp", build / "lib/d8.jar", "com.android.tools.r8.D8",
            "--release", "--min-api", "26", "--lib", jar, "--output", dex, *classes.rglob("*.class"))
        with zipfile.ZipFile(work / "base.apk", "a") as apk:
            apk.write(dex / "classes.dex", "classes.dex")
        run(build / ("zipalign" + EXE), "-f", "4", work / "base.apk", work / "aligned.apk")
        signer = [jdk / ("java" + EXE), "-jar", build / "lib/apksigner.jar"]
        run(*signer, "sign", "--ks", key, "--ks-pass", "file:" + str(password),
            "--v4-signing-enabled", "false", "--out", work / "signed.apk", work / "aligned.apk")
        run(*signer, "verify", "--verbose", work / "signed.apk")
        shutil.copyfile(work / "signed.apk", out / "TikSong.apk")
    print(out / "TikSong.apk")


if __name__ == "__main__":
    main()
