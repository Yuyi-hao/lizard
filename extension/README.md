# Lizard: AI code review for LeetCode (Bring Your Own LLM)

A Chrome / Edge / Brave / Opera extension that adds an **AI Analyze** button next to LeetCode's own (premium) Analyze button on the submission page. LeetCode's button is not touched. Clicking ours opens an **Analyze** tab in LeetCode's tab strip, next to *Description / Editorial / Solutions / Submissions / Accepted*. The tab sends your submission to **your own LLM** (a cloud API key or a local model URL) and shows:

- **Approach**: current vs. suggested technique, key idea, a follow-up to consider
- **Efficiency**: current vs. optimal **time and space complexity**, each with a growth-curve chart
- **Language-level optimization**: when your Big-O is already optimal but your runtime/memory percentile is low, it explains the constant-factor / language-quirk gap and gives before/after snippets from *your* code
- **Code style**: readability, structure, suggestions
- **Improved code**: a drop-in solution in the same language with a list of the changes (copy button)
- Failed submissions (WA/TLE/MLE/RE) get a diagnosis plus a fix
- **Usage**: tokens and cost for every analysis, plus a toolbar popup and a full **dashboard** (totals, tokens-per-day chart, current settings, per-model table, searchable saved analyses, export/import)

Full documentation, including a from-scratch tutorial, lives in [`../docs/`](../docs/README.md). The homepage is [`../site/index.html`](../site/index.html).

![preview](docs/preview.png)

## Install

1. Run `python build.py` in the project root (or use this `extension` folder directly).
2. Open `chrome://extensions` (or `edge://`, `brave://`, `opera://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select `dist/folders/lizard-<browser>` (or this folder).
4. The settings page opens on first install. Choose a preset and paste a key if needed. Then click **Load models**, pick a model and click **Save** (this grants access to that URL). Finish with **Test connection**.

## Use

Open any submission on leetcode.com (submit a solution, or go to *Submissions* and open one). Next to LeetCode's own Analyze button you'll see **✨ AI Analyze**. Click it and an **Analyze** tab opens and starts the analysis. Click any LeetCode tab to switch back. The Analyze tab stays in the strip until you close it with ×.

Results are saved per submission, so reopening it later costs nothing. Click ↻ to re-run. Click the toolbar icon for today's usage, or open the dashboard to browse every saved analysis.

## Providers

| Preset | API format | Base URL | Key |
|---|---|---|---|
| Ollama | OpenAI-compatible | `http://localhost:11434/v1` | none |
| LM Studio | OpenAI-compatible | `http://localhost:1234/v1` | none |
| llama.cpp server | OpenAI-compatible | `http://localhost:8080/v1` | none |
| Groq / OpenRouter / OpenAI | OpenAI-compatible | provider's `/v1` URL | required |
| Anthropic (Claude) | Anthropic Messages | `https://api.anthropic.com` | required (default model `claude-opus-5-5`) |
| vLLM / Mistral / anything else | OpenAI-compatible | provider's `/v1` URL | usually |
| Google Gemini | Gemini generateContent | `https://generativelanguage.googleapis.com/v1beta` | required |

**Local model tips**
- Ollama returns **403** for unknown origins on some versions. Restart it with `OLLAMA_ORIGINS=chrome-extension://*`.
- LM Studio: enable CORS in the server settings.
- Small models (<7B) often produce broken JSON. A 14B+ coder model (e.g. `qwen2.5-coder:14b`) or any cloud model works well.

## What gets sent

For each analysis the extension sends one request to the endpoint you configured. The request contains:

- the problem statement, difficulty and topic tags
- your code and its language
- the verdict and testcases passed
- runtime and memory with their "beats %"
- for failed submissions: the failing input, expected output and your output

Data is fetched from LeetCode's own GraphQL API using your logged-in session, with DOM scraping as a fallback. Nothing else is sent anywhere. Your API key is stored in `chrome.storage.local` on this machine.

## How it works

```
content.js (leetcode.com)                       background.js (service worker)
 ├ watches the SPA for [data-e2e-locator="submission-result"]
 ├ adds ✨ AI Analyze next to LeetCode's button (theirs untouched)
 ├ adds an "Analyze" tab to the flexlayout tab strip; its body is an
 │  overlay outside React's tree, sized to the tabset's content pane
 ├ gathers context: GraphQL (question + submissionDetails),
 │  falls back to scraping the page
 ├ opens a port ─────── context ───────────────▶ builds the prompt
 │                                               calls OpenAI-compatible / Anthropic / Gemini
 │◀────────────── JSON result ───────────────── extracts and repairs JSON
 └ renders a shadow-DOM panel (render.js + charts.js) and saves it
```

| File | Purpose |
|---|---|
| `manifest.json` | MV3 manifest. `leetcode.com` access plus an optional host permission requested for your LLM URL only |
| `src/content.js` | Page detection, data gathering, the Analyze tab, saving analyses |
| `src/background.js` | Prompt, provider adapters, model listing, retries, JSON parsing, usage logging |
| `src/render.js` | Shared renderer for an analysis (used by the tab and the dashboard) |
| `src/charts.js` | SVG complexity charts and Big-O → growth-class mapping |
| `src/pricing.js` | Prices, cost calculation, usage summaries and formatting |
| `src/styles.js` | Panel CSS (light/dark, follows LeetCode's theme) |
| `options/` | Settings page (provider, model dropdown, prices, usage statistics) |
| `dashboard/` | Full-page dashboard |
| `popup/` | Toolbar popup |

## Limitations

- Only supports leetcode.com. leetcode.cn uses different APIs.
- LeetCode changes its markup from time to time. The button is anchored to `data-e2e-locator="submission-result"` and the tab to the `#submission-detail_tab` / `#description_tab` tab buttons (flexlayout). If these change, update `findResultEl()`, `findHeaderRow()` and `findTabStrip()` in `src/content.js`.
- Complexity and percentile advice comes from the model. Treat it as a reviewer's opinion, not a proof. LeetCode runtimes are noisy.
