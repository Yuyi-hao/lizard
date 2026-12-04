# Lizard

AI code review for your LeetCode submissions, using **your own LLM**: a cloud API key or a local model such as Ollama.

Works on Chrome, Edge, Brave and Opera.

## What it does

Lizard adds an **AI Analyze** button next to LeetCode's Analyze button and shows the review in a new **Analyze** tab:

- **Verdict:** OPTIMAL, SUBOPTIMAL or INCORRECT, with a one-line summary
- **Approach:** yours compared with the optimal one
- **Complexity:** time and space charts, plus step-by-step math
- **Language tips:** shown when your Big-O is optimal but your runtime still ranks low
- **Clean code:** an idiomatic rewrite with the changes listed
- **Follow-up:** an interview-style question, with a hint

Analyses are saved locally. A dashboard shows token use and cost.

## Install

```
python build.py
```

1. Open `chrome://extensions` (or `edge://`, `brave://`, `opera://`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose `dist/folders/lizard-<browser>`.
4. In the extension's settings, pick a provider, choose a model and click **Save**.

## Providers

| Kind | Examples |
|---|---|
| Local | Ollama, LM Studio, llama.cpp |
| Cloud | Anthropic, OpenAI, Gemini, OpenRouter, Groq |

## Project layout

| Path | Contents |
|---|---|
| `extension/` | The extension source |
| `build.py` | Builds a folder and a zip for each browser |