# Which files you need

Chrome, Edge, Brave and Opera all use the **same files**. No changes per browser.

## Required (the extension won't load without these)

The authoritative list is `RUNTIME_FILES` in `build.py`; `python build.py --list` prints it.

```
manifest.json
src/background.js        calls your LLM, logs usage
src/pricing.js           prices, cost, usage summaries
src/charts.js            complexity charts
src/styles.js            panel styling
src/render.js            draws an analysis (tab + dashboard)
src/content.js           button + Analyze tab on leetcode.com
options/options.html     settings page
options/options.css
options/options.js
dashboard/dashboard.html full-page dashboard
dashboard/dashboard.css
dashboard/dashboard.js
popup/popup.html         toolbar popup
popup/popup.css
popup/popup.js
icons/icon16.png
icons/icon32.png
icons/icon48.png
icons/icon128.png
```

## Not needed at runtime (safe to leave out)

```
README.md
FILES.md
docs/preview.png
```

## Zipping by hand

Select the **contents** of the folder (`manifest.json`, `src`, `options`, `dashboard`, `popup`, `icons`), not the folder itself, and zip them. `manifest.json` must be at the top level of the zip.

Or run `python build.py` from the project root to get, per browser, a ready folder in `dist/folders/` and a zip in `dist/zips/`
(`python build.py opera` for one browser, `python build.py --list` to see the file list).

## Installing (unpacked)

| Browser | Extensions page | Steps |
|---|---|---|
| Chrome | `chrome://extensions` | Turn on **Developer mode** (top right) → **Load unpacked** → pick the folder |
| Edge | `edge://extensions` | Turn on **Developer mode** (left sidebar) → **Load unpacked** → pick the folder |
| Brave | `brave://extensions` | Turn on **Developer mode** (top right) → **Load unpacked** → pick the folder |
| Opera | `opera://extensions` | Turn on **Developer mode** (top right) → **Load unpacked** → pick the folder |

"Load unpacked" needs a folder, not a zip: unzip first, or use `dist/folders/lizard-<browser>/`. Zips are for sharing or for uploading to a store (Chrome Web Store, Edge Add-ons, Opera Add-ons). Brave installs from the Chrome Web Store.

Minimum version: Chromium 116 (any Chrome, Edge, Brave or Opera from mid-2023 onward).

### Opera note
In Opera, if the button doesn't appear on leetcode.com, open the extension's details on `opera://extensions` and make sure site access is set to allow leetcode.com.
