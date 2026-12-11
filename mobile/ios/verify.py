"""Verify the ARM64 executable pages and the resources sealed into a device IPA."""
import hashlib
import plistlib
from pathlib import Path
import struct
import sys
import zipfile


def verify(ipa):
    root = "Payload/TikSong.app/"
    with zipfile.ZipFile(ipa) as archive:
        if archive.testzip() is not None:
            raise ValueError("IPA archive checksum failed")
        verify_bundle(archive, root, "TikSong")
        verify_bundle(archive, root + "PlugIns/TikSongShare.appex/", "TikSongShare")
        for name in archive.namelist():
            if name.startswith(root + "Frameworks/") and name.endswith(".framework/Info.plist"):
                info = plistlib.loads(archive.read(name))
                verify_bundle(archive, name[:-len("Info.plist")], info["CFBundleExecutable"], framework=True)


def verify_bundle(archive, root, executable, framework=False):
    binary = archive.read(root + executable)
    resources = archive.read(root + "_CodeSignature/CodeResources")
    info = archive.read(root + "Info.plist")
    if struct.unpack_from("<IIII", binary)[:2] != (0xfeedfacf, 0x0100000c):
        raise ValueError("Expected an ARM64 Mach-O executable")
    cursor = 32
    signature = None
    for _ in range(struct.unpack_from("<I", binary, 16)[0]):
        cmd, length = struct.unpack_from("<II", binary, cursor)
        if cmd == 0x1d:
            off, size = struct.unpack_from("<II", binary, cursor + 8)
            signature = binary[off:off + size]
        cursor += length
    if not signature:
        raise ValueError("Missing embedded code signature")
    count = struct.unpack_from(">I", signature, 8)[0]
    entries = dict(struct.unpack_from(">II", signature, 12 + i * 8) for i in range(count))
    directory = signature[entries[0]:]
    _, _, _, _, hashes, _, slots, pages, limit, width, algorithm, _, shift = struct.unpack_from(">9I4B", directory)
    if algorithm != 2 or width != 32 or slots < 3 or pages != (limit + (1 << shift) - 1) >> shift:
        raise ValueError("Unexpected CodeDirectory format")
    def check(data, slot):
        pos = hashes + slot * width
        if hashlib.sha256(data).digest() != directory[pos:pos + width]:
            raise ValueError(f"CodeDirectory hash mismatch at slot {slot}")
    if not framework:
        xml = signature[entries[5]:]
        ent = plistlib.loads(xml[8:struct.unpack_from(">I", xml, 4)[0]])
        if "group.app.tiksong.player" not in ent.get("com.apple.security.application-groups", []):
            raise ValueError(f"Missing share group in {executable}")
        check(xml[:struct.unpack_from(">I", xml, 4)[0]], -5)
    check(info, -1)
    check(resources, -3)
    for i in range(pages):
        check(binary[i << shift:min((i + 1) << shift, limit)], i)
    files = plistlib.loads(resources)["files2"]
    if executable == "TikSong" and "device.html" not in files:
        raise ValueError("The offline player is missing from the resource seal")
    for name, metadata in files.items():
        if "cdhash" in metadata and (name == "PlugIns/TikSongShare.appex" or
                                     (name.startswith("Frameworks/") and name.endswith(".framework"))):
            continue  # Nested code is verified separately.
        if hashlib.sha256(archive.read(root + name)).digest() != metadata["hash2"]:
            raise ValueError(f"Resource checksum mismatch for {name}")
    print(f"Verified {pages} ARM64 code pages, Info.plist and {len(files)} sealed resources.")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
