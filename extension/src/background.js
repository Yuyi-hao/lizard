/* Lizard: background service worker.
 * Holds no state besides settings in chrome.storage.local. Content scripts open a
 * long-lived port ("lca") per analysis; an open port keeps the worker alive while
 * a slow (e.g. local) model is generating.
 */
'use strict';

importScripts('pricing.js');
const { USAGE_KEY, USAGE_MAX, computeCost, summarize, startOfToday } = globalThis.LCA_PRICING;

const SETTINGS_KEY = 'lca:settings';
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

const DEFAULT_SETTINGS = {
  provider: 'openai',                    // 'openai' (OpenAI-compatible) | 'anthropic' | 'gemini'
  baseUrl: 'http://localhost:11434/v1',  // Ollama's OpenAI-compatible endpoint
  apiKey: '',
  model: 'qwen2.5-coder:14b',
  temperature: 0.2,                      // ignored for Anthropic (newer models reject sampling params)
  jsonMode: true,                        // response_format / responseMimeType when supported
  anthropicEffort: 'medium',             // '' = don't send output_config.effort
  autoAnalyze: false,
  extraInstructions: ''
};

const COMPLEXITY_CLASSES = ['1', 'logn', 'sqrtn', 'n', 'nlogn', 'n2', 'n2logn', 'n3', '2n', 'n!'];

async function getSettings() {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
  return { ...DEFAULT_SETTINGS, ...stored };
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

/* ------------------------------------------------------------------ prompt */

const SYSTEM_PROMPT = `You are a concise, practical coding interview coach reviewing a LeetCode submission.
You receive the problem statement, the user's code, the language, the verdict, and runtime/memory percentiles ("beats X%" of other submissions in the same language).

Rules:
1. Order for fast scanning: verdict first, then approach, complexity, code review, follow-up. Keep every explanation crisp and direct. No filler praise.
2. VERDICT: "OPTIMAL" when time and space both match the best known for this problem, "SUBOPTIMAL" when either can improve, "INCORRECT" when the submission is not Accepted. The headline is one sentence with the key numbers (e.g. "Optimal O(n) time, though space can drop to O(k).").
3. COMPLEXITY: give Big-O for time AND space of the user's code and the best achievable. Use the problem's variable names when natural (N, M, K, V+E, ...). Count auxiliary space only (exclude input/output) unless the output dominates.
   - Map each complexity to ONE growth class from this exact list for charting: ${COMPLEXITY_CLASSES.map(c => JSON.stringify(c)).join(', ')}. For multi-variable complexities pick the class of the dominant term assuming all variables are similar size (e.g. O(N*M) -> "n2", O(N+M) -> "n", O(N log K) -> "nlogn").
   - math_breakdown: explain time and space deductively in 2-4 short steps each (loop iterations × work per step = total operations; structure size × entry size = memory), ending with a "Total: ... = O(...)" step. Intuitive, no academic notation, but show exactly why it reduces to that Big-O.
4. CODE REVIEW: focus on idiomatic, readable improvements in the user's language (clean naming, enumerate/zip in Python, early returns, standard-library helpers). Ignore nanosecond micro-optimizations here. improved_code is a complete drop-in solution in the SAME language and SAME function signature; leave it "" (and changes []) when the code is already clean, optimal and idiomatic. If the verdict is not Accepted, explain the bug or the TLE/MLE cause in status_note and fix it in improved_code.
5. LANGUAGE-LEVEL OPTIMIZATION (separate from the code review): only when the algorithm is already asymptotically optimal but the runtime or memory percentile is low (below ~50%), or the verdict is TLE. Then set applicable = true and give at most 3 tips that make a real difference in this language (e.g. Python: builtin calls like max/min in a hot loop, recursion overhead, dicts where an array works; Java: boxed collections, streams in hot loops; C++: missing reserve(), endl, copying by value). Each tip shows a short before/after taken from the user's code. Say so when the gap is small, since LeetCode runtimes are noisy. Otherwise applicable = false and tips [].
6. FOLLOW-UP: one realistic interview follow-up or changed constraint, plus a concrete data-structure or algorithm hint for solving it.
7. Plain sentences; you may use \`inline code\` and **bold**. No headings.

Respond with ONE JSON object and nothing else (no markdown fences), exactly this shape:
{
  "verdict": {
    "status": "OPTIMAL" | "SUBOPTIMAL" | "INCORRECT",
    "headline": "crisp one-sentence takeaway"
  },
  "status_note": "why it failed and how to fix it, or \\"\\" if Accepted",
  "approach": {
    "user_pattern": "Topic / Technique used by the user, e.g. Array / Sliding Window",
    "optimal_pattern": "Topic / Technique that is best for this problem",
    "key_idea": "one-sentence core logic of the optimal approach"
  },
  "complexity": {
    "time": "O(...)", "time_optimal": "O(...)",
    "time_class": "<class>", "time_optimal_class": "<class>",
    "space": "O(...)", "space_optimal": "O(...)",
    "space_class": "<class>", "space_optimal_class": "<class>",
    "math_breakdown": {
      "time_steps": ["Step 1: single pass over n elements = n iterations", "Step 2: O(1) work per iteration", "Total: n × O(1) = O(n)"],
      "space_steps": ["Step 1: three index variables", "Total: constant extra memory = O(1)"]
    },
    "suggestions": "what to change algorithmically, or confirm it is optimal"
  },
  "code_review": {
    "readability": "Excellent|Good|Fair|Poor",
    "structure": "Excellent|Good|Fair|Poor",
    "style_notes": "one or two sentences on naming, structure, idioms",
    "language": "python3",
    "improved_code": "clean, idiomatic full solution, or \\"\\"",
    "changes": ["short bullet per readability/idiom change"]
  },
  "language_optimization": {
    "applicable": false,
    "diagnosis": "why the runtime/memory percentile lags, or \\"\\"",
    "tips": [ { "title": "short", "detail": "why it helps", "before": "snippet", "after": "snippet" } ]
  },
  "follow_up": {
    "question": "realistic interview follow-up or changed constraint",
    "hint": "concrete data structure or algorithm hint"
  }
}`;

function htmlToText(html) {
  if (!html) return '';
  return html
    .replace(/<sup>(.*?)<\/sup>/gi, '^$1')
    .replace(/<sub>(.*?)<\/sub>/gi, '_$1')
    .replace(/<(br|\/p|\/li|\/pre|\/div|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildUserPrompt(ctx, settings) {
  const pct = v => (v == null || v === '' ? 'unknown' : `beats ${Number(v).toFixed(2)}%`);
  const lines = [];
  lines.push(`# Problem: ${ctx.problem.frontendId ? ctx.problem.frontendId + '. ' : ''}${ctx.problem.title || ctx.problem.slug}`);
  if (ctx.problem.difficulty) lines.push(`Difficulty: ${ctx.problem.difficulty}`);
  if (ctx.problem.tags?.length) lines.push(`LeetCode topic tags: ${ctx.problem.tags.join(', ')}`);
  lines.push('', '## Statement', htmlToText(ctx.problem.contentHtml) || '(statement unavailable; infer from the code and title)');
  lines.push('', '## Submission');
  lines.push(`Verdict: ${ctx.submission.status || 'unknown'}`);
  if (ctx.submission.totalTestcases) lines.push(`Testcases passed: ${ctx.submission.totalCorrect ?? '?'} / ${ctx.submission.totalTestcases}`);
  lines.push(`Language: ${ctx.submission.langLabel || ctx.submission.lang || 'unknown'}`);
  lines.push(`Runtime: ${ctx.submission.runtime || 'unknown'} (${pct(ctx.submission.runtimePercentile)})`);
  lines.push(`Memory: ${ctx.submission.memory || 'unknown'} (${pct(ctx.submission.memoryPercentile)})`);
  if (ctx.submission.lastTestcase) lines.push(`Failing input: ${ctx.submission.lastTestcase}`);
  if (ctx.submission.expectedOutput) lines.push(`Expected: ${ctx.submission.expectedOutput}`);
  if (ctx.submission.codeOutput) lines.push(`Got: ${ctx.submission.codeOutput}`);
  if (ctx.submission.runtimeError) lines.push(`Runtime error: ${ctx.submission.runtimeError}`);
  if (ctx.submission.compileError) lines.push(`Compile error: ${ctx.submission.compileError}`);
  const lowRt = ctx.submission.runtimePercentile != null && Number(ctx.submission.runtimePercentile) < 50;
  const lowMem = ctx.submission.memoryPercentile != null && Number(ctx.submission.memoryPercentile) < 50;
  if (lowRt || lowMem) {
    lines.push('', `NOTE: ${[lowRt && 'runtime', lowMem && 'memory'].filter(Boolean).join(' and ')} percentile is below 50%. If the algorithm is already optimal, focus language_optimization on closing this constant-factor gap.`);
  }
  lines.push('', '## Code', '```' + (ctx.submission.lang || ''), ctx.submission.code || '', '```');
  if (settings.extraInstructions?.trim()) lines.push('', '## Extra instructions from the user', settings.extraInstructions.trim());
  lines.push('', 'Return only the JSON object.');
  return lines.join('\n');
}

/* --------------------------------------------------------------- providers */

function joinUrl(base, path) {
  return base.replace(/\/+$/, '') + path;
}

async function fetchWithTimeout(url, init, signal) {
  if (signal?.aborted) throw signal.reason || new Error('cancelled');  // cancelled before we started
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('Request timed out after 5 minutes')), REQUEST_TIMEOUT_MS);
  const onAbort = () => ctrl.abort(signal.reason);
  signal?.addEventListener('abort', onAbort);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function readError(res) {
  let body = '';
  try { body = await res.text(); } catch { /* ignore */ }
  try {
    const j = JSON.parse(body);
    body = j.error?.message || j.error || j.message || body;
    if (typeof body !== 'string') body = JSON.stringify(body);
  } catch { /* not JSON */ }
  return `HTTP ${res.status}${body ? ': ' + String(body).slice(0, 500) : ''}`;
}

/** Parse a JSON response, with a readable error when the server sent something else. */
async function readJson(res, url) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const snippet = text.trim().slice(0, 120) || '(empty)';
    throw new Error(`${url} did not return JSON (got: "${snippet}"). Check the Base URL. ` +
      'The service may have moved or shut down, or a proxy/firewall may be answering instead.');
  }
}

async function callOpenAICompatible(s, system, user, signal) {
  const url = joinUrl(s.baseUrl || 'http://localhost:11434/v1', '/chat/completions');
  const headers = { 'content-type': 'application/json' };
  if (s.apiKey) headers.authorization = `Bearer ${s.apiKey}`;
  const body = {
    model: s.model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature: Number(s.temperature),
    stream: false
  };
  if (s.jsonMode) body.response_format = { type: 'json_object' };
  // OpenRouter reports the real charged cost when asked.
  if (/openrouter\.ai/.test(url)) body.usage = { include: true };

  let res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, signal);
  if (!res.ok && s.jsonMode && (res.status === 400 || res.status === 422)) {
    // Some servers/models reject response_format (400/422); retry once without it.
    // Not for 401/403/404/429: those fail the same way without it.
    delete body.response_format;
    res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, signal);
  }
  if (!res.ok) throw new Error(await readError(res));
  const j = await readJson(res, url);
  const text = j.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty response from model: ' + JSON.stringify(j).slice(0, 300));
  const u = j.usage || {};
  return {
    text,
    model: j.model || s.model,
    usage: { input: u.prompt_tokens ?? null, output: u.completion_tokens ?? null, cost: u.cost ?? null }
  };
}

async function callAnthropic(s, system, user, signal) {
  const url = joinUrl(s.baseUrl || 'https://api.anthropic.com', '/v1/messages');
  const model = s.model || 'claude-opus-5-5';
  const headers = {
    'content-type': 'application/json',
    'x-api-key': s.apiKey,
    'anthropic-version': '2026-10-21',
    'anthropic-dangerous-direct-browser-access': 'true'
  };
  const body = {
    model,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content: user }]
  };
  if (s.anthropicEffort) body.output_config = { effort: s.anthropicEffort };
  // Server-side refusal fallback on models that support it.
  const supportsFallback = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
  if (supportsFallback) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }

  let res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, signal);
  if (!res.ok && res.status === 400 && (supportsFallback || body.output_config)) {
    // Proxies / older models may not accept these optional fields: retry plain,
    // but only when the error is about them (a bad model id fails either way).
    const err = await readError(res);
    if (!/fallback|output_config|effort|beta/i.test(err)) throw new Error(err);
    delete headers['anthropic-beta']; delete body.fallbacks; delete body.output_config;
    res = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, signal);
  }
  if (!res.ok) throw new Error(await readError(res));
  const j = await readJson(res, url);
  if (j.stop_reason === 'refusal') {
    throw new Error('The model declined this request' + (j.stop_details?.explanation ? ': ' + j.stop_details.explanation : '.'));
  }
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (!text) throw new Error('Empty response from Claude (stop_reason: ' + j.stop_reason + ')');
  if (j.stop_reason === 'max_tokens') console.warn('[LCA] Claude hit max_tokens; JSON may be truncated');
  const u = j.usage || {};
  return {
    text,
    model: j.model || model,  // may be the fallback model if a refusal fallback ran
    usage: {
      input: u.input_tokens != null ? u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) : null,
      output: u.output_tokens ?? null  // includes thinking tokens
    }
  };
}

async function callGemini(s, system, user, signal) {
  const base = s.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  const url = joinUrl(base, `/models/${encodeURIComponent(s.model)}:generateContent`);
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature: Number(s.temperature) }
  };
  if (s.jsonMode) body.generationConfig.responseMimeType = 'application/json';
  const post = () => fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': s.apiKey },
    body: JSON.stringify(body)
  }, signal);
  let res = await post();
  if (!res.ok && res.status === 400 && body.generationConfig.responseMimeType) {
    // Some models reject JSON mode; retry once without it (extractJson still parses the reply).
    delete body.generationConfig.responseMimeType;
    res = await post();
  }
  if (!res.ok) throw new Error(await readError(res));
  const j = await readJson(res, url);
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!text) throw new Error('Empty response from Gemini: ' + JSON.stringify(j.promptFeedback || j).slice(0, 300));
  const u = j.usageMetadata || {};
  return {
    text,
    model: j.modelVersion || s.model,
    usage: {
      input: u.promptTokenCount ?? null,
      // "thinking" tokens are billed as output
      output: u.candidatesTokenCount != null || u.thoughtsTokenCount != null
        ? (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) : null
    }
  };
}

/* ------------------------------------------------------------ model list */

async function listModels(s) {
  const headers = {};
  let url;
  if (s.provider === 'gemini') {
    url = joinUrl(s.baseUrl || 'https://generativelanguage.googleapis.com/v1beta', '/models?pageSize=1000');
    headers['x-goog-api-key'] = s.apiKey;
  } else if (s.provider === 'anthropic') {
    url = joinUrl(s.baseUrl || 'https://api.anthropic.com', '/v1/models?limit=1000');
    headers['x-api-key'] = s.apiKey;
    headers['anthropic-version'] = '2026-10-21';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else {
    url = joinUrl(s.baseUrl || 'http://localhost:11434/v1', '/models');
    if (s.apiKey) headers.authorization = `Bearer ${s.apiKey}`;
  }
  const res = await fetchWithTimeout(url, { headers }, undefined);
  if (!res.ok) throw new Error(await readError(res));
  const j = await readJson(res, url);
  if (s.provider === 'gemini') {
    return (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .filter(id => /gemini/i.test(id) && !/embed|tts|image|aqa|audio|live|robotics|computer-use/i.test(id));
  }
  return (j.data || j.models || [])
    .filter(m => m.active !== false)  // Groq marks retired models inactive
    .map(m => m.id || m.name).filter(Boolean)
    .filter(id => !NON_CHAT_MODEL.test(id));
}

// Models that can't do a chat-style analysis: safety classifiers, speech, embeddings, images.
const NON_CHAT_MODEL = /embed|whisper|tts|dall-e|moderation|transcribe|guard|safeguard|safety|classif|playai|orpheus|speech|audio|image|rerank/i;

/** Pick a sensible default from a provider's model list. */
function pickDefaultModel(provider, ids, baseUrl = '') {
  if (!ids.length) return '';
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/.test(baseUrl);
  if (provider === 'openai' && !isLocal) {
    // Cloud OpenAI-compatible (Groq, OpenRouter, …): prefer the biggest model by
    // parameter count in its name (70b, 120b…); agentic "compound" systems last.
    const size = id => {
      const m = id.match(/(\d+(?:\.\d+)?)b\b/i);
      return m ? parseFloat(m[1]) : 0;
    };
    const ranked = ids.filter(id => !/compound|mini|nano|tiny/i.test(id)).sort((a, b) => size(b) - size(a));
    if (ranked.length && size(ranked[0]) > 0) return ranked[0];
    return ranked[0] || ids[0];
  }
  const version = id => parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [])[1] || '0');
  if (provider === 'gemini') {
    // Newest stable Flash (fast, available on free-tier keys), else newest of anything.
    const stable = ids.filter(id => !/preview|exp|lite|-\d{3,}$|latest/i.test(id));
    const flash = stable.filter(id => /flash/i.test(id)).sort((a, b) => version(b) - version(a));
    if (flash.length) return flash[0];
    return [...(stable.length ? stable : ids)].sort((a, b) => version(b) - version(a))[0];
  }
  if (provider === 'anthropic') {
    return ids.find(id => id === 'claude-opus-5-5') || ids[0];
  }
  return ids[0];
}

async function callProvider(s, system, user, signal, { persistModel = true } = {}) {
  if (!s.model && s.provider !== 'anthropic') {
    // No model chosen yet: ask the provider and remember the pick.
    try {
      s.model = pickDefaultModel(s.provider, await listModels(s), s.baseUrl);
    } catch { /* fall through to the error below */ }
    if (s.model && persistModel) {
      const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
      await chrome.storage.local.set({ [SETTINGS_KEY]: { ...stored, model: s.model } });
    }
  }
  if (!s.model && s.provider !== 'anthropic') throw new Error('No model configured. Open the extension settings and click "Load models".');
  if ((s.provider === 'anthropic' || s.provider === 'gemini') && !s.apiKey) throw new Error('API key missing. Open the extension settings.');
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/.test(s.baseUrl || '');
  const once = () => {
    switch (s.provider) {
      case 'anthropic': return callAnthropic(s, system, user, signal);
      case 'gemini': return callGemini(s, system, user, signal);
      default: return callOpenAICompatible(s, system, user, signal);
    }
  };
  try {
    // Retry temporary overload / rate-limit errors (HTTP 429, 500, 502, 503, 504, 529).
    const delays = [2000, 6000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await once();
      } catch (e) {
        const temporary = /HTTP (429|500|502|503|504|529)\b/.test(e?.message || '');
        if (!temporary || attempt >= delays.length || signal?.aborted) throw e;
        await new Promise(r => setTimeout(r, delays[attempt]));
        if (signal?.aborted) throw signal.reason || e;  // cancelled while waiting: don't send again
      }
    }
  } catch (e) {
    const m = e?.message || String(e);
    if (/HTTP (503|529)\b/.test(m) || /overloaded|high demand/i.test(m)) {
      throw new Error(m + `\nThe provider is overloaded right now (tried 3 times). Wait a minute, or pick another model in settings ("Load models").`);
    }
    if (/HTTP 429\b/.test(m)) {
      throw new Error(m + '\nRate limit / free-tier quota reached. Wait a bit, or switch to another model or provider in settings.');
    }
    if (/classification model|guard|does not support chat|not a chat model/i.test(m)) {
      throw new Error(m + `\n"${s.model}" is a safety/classification model, not a chat model. Open settings, click "Load models" and pick a chat model.`);
    }
    if (e instanceof TypeError && /fetch/i.test(m)) {
      throw new Error(`Could not reach ${s.baseUrl}. ` + (isLocal
        ? 'Is your local server running? Also open the extension settings and click Save once so the extension is allowed to contact this URL.'
        : 'Check the URL, then open the extension settings and click Save to grant access to it.'));
    }
    if (isLocal && /HTTP 403/.test(m)) {
      throw new Error(m + '\nOllama rejects unknown origins: restart it with OLLAMA_ORIGINS=chrome-extension://* (LM Studio: enable CORS in server settings).');
    }
    if (/HTTP 401|HTTP 403/.test(m)) throw new Error(m + '\nCheck your API key in the extension settings.');
    throw e;
  }
}

/* ------------------------------------------------------------ JSON parsing */

function extractJson(text) {
  let t = String(text)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')   // reasoning models (deepseek-r1, qwq…)
    .trim();
  // The object runs from the first "{" to the last "}". That also strips a ```json
  // wrapper or chatty text around it, and never cuts at a ``` fence that sits
  // inside a string value (e.g. improved code), which a fence regex would.
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Model did not return JSON');
  const candidate = t.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch (firstError) {
    // Common small-model mistake: trailing commas before } or ].
    // (Curly quotes are left alone: inside string values they are valid text.)
    try {
      return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
    } catch {
      throw firstError;
    }
  }
}

/* -------------------------------------------------------------------- usage */

/** Usage + cost for one call. Pricing is looked up by the model that answered,
 *  then by the configured model (they differ e.g. "gemini-x" vs "gemini-x-001"). */
function usageWithCost(settings, answeredModel, usage) {
  let c = computeCost(settings, answeredModel, usage);
  if (c.costSource == null && answeredModel !== settings.model) c = computeCost(settings, settings.model, usage);
  return { input: usage?.input ?? null, output: usage?.output ?? null, ...c };
}

/** Append to the usage log and return today's totals. Called even if the reply
 *  later fails to parse: those tokens were still spent. */
async function recordUsage(entry) {
  const log = (await chrome.storage.local.get(USAGE_KEY))[USAGE_KEY] || [];
  log.push(entry);
  if (log.length > USAGE_MAX) log.splice(0, log.length - USAGE_MAX);
  await chrome.storage.local.set({ [USAGE_KEY]: log });
  const since = startOfToday();
  return summarize(log.filter(e => e.at >= since));
}

/* ---------------------------------------------------------------- messaging */

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'lca') return;
  const abort = new AbortController();
  port.onDisconnect.addListener(() => abort.abort(new Error('cancelled')));

  port.onMessage.addListener(async msg => {
    if (msg?.type !== 'analyze') return;
    const send = m => { try { port.postMessage(m); } catch { /* port closed */ } };
    let raw = '';
    try {
      const settings = await getSettings();
      const user = buildUserPrompt(msg.context, settings);
      send({ type: 'progress', text: `Asking ${settings.model || 'model'}…` });
      const started = Date.now();
      const { text, model, usage: rawUsage } = await callProvider(settings, SYSTEM_PROMPT, user, abort.signal);
      raw = text;
      const usage = usageWithCost(settings, model, rawUsage);
      let today = null;
      try {
        today = await recordUsage({
          at: Date.now(), provider: settings.provider, model,
          problem: msg.context?.problem?.title || msg.context?.problem?.slug || '',
          input: usage.input, output: usage.output, cost: usage.cost, costSource: usage.costSource
        });
      } catch (err) { console.warn('[LCA] could not record usage', err); }
      const data = extractJson(text);
      send({
        type: 'result',
        data,
        meta: { model, provider: settings.provider, ms: Date.now() - started, at: Date.now(), usage, today }
      });
    } catch (e) {
      if (abort.signal.aborted && String(abort.signal.reason?.message) === 'cancelled') return;
      send({ type: 'error', error: e?.message || String(e), raw });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'test-connection') {
    (async () => {
      try {
        const s = { ...(await getSettings()), ...(msg.settings || {}) };
        const { text, model, usage } = await callProvider(
          s,
          'You are a connectivity check. Reply with JSON only.',
          'Reply with exactly {"ok": true}',
          undefined,
          { persistModel: false }  // a test must not change saved settings
        );
        let ok = false;
        try { ok = extractJson(text).ok === true; } catch { /* model replied but not JSON */ }
        sendResponse({ ok: true, json: ok, model, sample: text.slice(0, 200), usage: usageWithCost(s, model, usage) });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true; // async response
  }
  if (msg?.type === 'list-models') {
    (async () => {
      try {
        const s = { ...(await getSettings()), ...(msg.settings || {}) };
        const models = await listModels(s);
        sendResponse({ ok: true, models, suggested: pickDefaultModel(s.provider, models, s.baseUrl) });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true;
  }
  if (msg?.type === 'open-dashboard') {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  }
  if (msg?.type === 'open-options') {
    chrome.runtime.openOptionsPage();
  }
  return false;
});
