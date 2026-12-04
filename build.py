#!/usr/bin/env python3
"""Package the extension for Chrome, Edge, Brave and Opera.

All four browsers are Chromium-based and run the same Manifest V3 package,
so each build contains identical files. For every browser this creates BOTH:

    dist/folders/lizard-<browser>/          folder -> pick this in "Load unpacked"
    dist/zips/lizard-<browser>-v<ver>.zip   zip    -> for sharing / store upload

Only files the extension needs at runtime are copied (no README, docs, ...).

Usage:
    python build.py                    # all browsers
    python build.py opera              # just one
    python build.py chrome edge        # several
    python build.py --list             # print the runtime file list and exit

Standard library only. Works on Windows, macOS and Linux.
"""

import argparse
import json
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "extension"
DIST = ROOT / "dist"

BROWSERS = ["chrome", "edge", "brave", "opera"]

# Everything the extension loads at runtime. Keep in sync with extension/FILES.md.
RUNTIME_FILES = [
    "manifest.json",
    "src/background.js",
    "src/pricing.js",
    "src/charts.js",
    "src/styles.js",
    "src/render.js",
    "src/content.js",
    "options/options.html",
    "options/options.css",
    "options/options.js",
    "dashboard/dashboard.html",
    "dashboard/dashboard.css",
    "dashboard/dashboard.js",
    "popup/popup.html",
    "popup/popup.css",
    "popup/popup.js",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "icons/icon128.png",
]


def check_sources() -> str:
    """Fail early if a file is missing or manifest.json is invalid. Returns the version."""
    missing = [f for f in RUNTIME_FILES if not (SRC / f).is_file()]
    if missing:
        sys.exit("Missing required file(s):\n  " + "\n  ".join(f"extension/{f}" for f in missing))
    try:
        manifest = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        sys.exit(f"extension/manifest.json is not valid JSON: {e}")
    return manifest.get("version", "0.0.0")


FOLDERS = DIST / "folders"
ZIPS = DIST / "zips"


def build(browser: str, version: str) -> tuple:
    # 1) unpacked folder (what "Load unpacked" needs)
    out_dir = FOLDERS / f"lizard-{browser}"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    for f in RUNTIME_FILES:
        target = out_dir / f
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SRC / f, target)

    # 2) zip of the same files
    zip_path = ZIPS / f"lizard-{browser}-v{version}.zip"
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    for old in ZIPS.glob(f"lizard-{browser}-v*.zip"):  # drop older versions
        old.unlink()
    # Entry names always use "/" (stores reject backslashes); manifest.json sits at the zip root.
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in RUNTIME_FILES:
            zf.write(out_dir / f, arcname=f)
    return out_dir, zip_path


def remove_old_layout() -> None:
    """Earlier builds wrote dist/<browser>/ and dist/*.zip directly; clean those up."""
    for b in BROWSERS:
        old = DIST / b
        if old.is_dir() and (old / "manifest.json").exists():
            shutil.rmtree(old)
    for z in DIST.glob("lizard-*.zip"):
        z.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description="Package the extension per browser.")
    parser.add_argument("browsers", nargs="*", metavar="browser",
                        help=f"one or more of: {', '.join(BROWSERS)} (default: all)")
    parser.add_argument("--list", action="store_true", help="print the runtime file list and exit")
    args = parser.parse_args()

    if args.list:
        print("\n".join(RUNTIME_FILES))
        return

    browsers = [b.lower() for b in args.browsers] or BROWSERS
    unknown = [b for b in browsers if b not in BROWSERS]
    if unknown:
        parser.error(f"unknown browser(s): {', '.join(unknown)} (choose from: {', '.join(BROWSERS)})")

    version = check_sources()
    DIST.mkdir(exist_ok=True)
    remove_old_layout()

    print(f"Built v{version}\n")
    for b in browsers:
        folder, zip_path = build(b, version)
        print(f"  {b:7} folder: {folder}")
        print(f"  {'':7} zip:    {zip_path}\n")

    print("To install: open <browser>://extensions, turn on Developer mode,")
    print("click 'Load unpacked' and choose the FOLDER above (not the zip).")
    print("After rebuilding, click the reload icon on the extension's card.")


if __name__ == "__main__":
    main()
