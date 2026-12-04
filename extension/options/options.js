'use strict';

const SETTINGS_KEY = 'lca:settings';
const CACHE_PREFIX = 'lca:result:';

const DEFAULTS = {
  provider: 'openai',
  baseUrl: 'http://localhost:11434/v1',
  apiKey: '',
  model: 'qwen2.5-coder:14b',
  temperature: 0.2,
  jsonMode: true,
  anthropicEffort: 'medium',
  autoAnalyze: false,
  extraInstructions: ''
};

const PRESETS = {
  ollama: { provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder:14b', apiKey: '',
    suggestions: ['qwen2.5-coder:14b', 'qwen2.5-coder:32b', 'deepseek-coder-v2:16b', 'llama3.1:8b'] },
  lmstudio: { provider: 'openai', baseUrl: 'http://localhost:1234/v1', model: '', apiKey: '' },
  llamacpp: { provider: 'openai', baseUrl: 'http://localhost:8080/v1', model: 'local', apiKey: '' },
  anthropic: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5',
    suggestions: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] },
  openai: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: '' },
  gemini: { provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: '' },
  openrouter: { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: '' },
  groq: { provider: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: '' }
};

const $ = id => document.getElementById(id);
const fields = ['provider', 'baseUrl', 'apiKey', 'model', 'temperature', 'jsonMode', 'anthropicEffort', 'autoAnalyze', 'extraInstructions'];

function setStatus(text, kind = '') {
  const el = $('status');
  el.textContent = text;
  el.className = kind;
}

function readForm() {
  const s = {};
  for (const f of fields) {
    const el = $(f);
    s[f] = el.type === 'checkbox' ? el.checked : el.value.trim();
  }
  s.temperature = Number(s.temperature || 0);
  s.prices = { ...prices };
  return s;
}

function writeForm(s) {
  for (const f of fields) {
    const el = $(f);
    if (el.type === 'checkbox') el.checked = !!s[f];
    else el.value = s[f] ?? '';
  }
  prices = { ...(s.prices || {}) };
  updateProviderUi();
  updatePriceFields();
}

/* ---- per-model prices ----------------------------------------------------------
 * prices = { "<model id>": { in, out } } in USD per 1M tokens. The two fields edit
 * the entry for the currently selected model; built-in list prices (Claude) are
 * shown when there's no custom entry.
 */
const { DEFAULT_PRICES, isLocalUrl, formatCost, formatTokens, summarize, startOfToday, USAGE_KEY } = globalThis.LCA_PRICING;
let prices = {};

function updatePriceFields() {
  const model = $('model').value.trim();
  const local = isLocalUrl($('baseUrl').value.trim());
  $('priceField').classList.toggle('hidden', local);
  $('priceModel').textContent = model || 'this model';
  const p = prices[model] || DEFAULT_PRICES[model];
  $('priceIn').value = p?.in ?? '';
  $('priceOut').value = p?.out ?? '';
  $('priceHint').textContent = !prices[model] && DEFAULT_PRICES[model]
    ? 'Pre-filled with the provider\'s list price. Edit if yours differs.'
    : 'Used to estimate the cost of each analysis. Leave empty for free tiers. OpenRouter reports its real cost automatically.';
}

function onPriceInput() {
  const model = $('model').value.trim();
  if (!model) return;
  const pin = $('priceIn').value.trim();
  const pout = $('priceOut').value.trim();
  if (pin === '' && pout === '') delete prices[model];
  else prices[model] = { in: pin === '' ? 0 : Number(pin), out: pout === '' ? 0 : Number(pout) };
}
$('priceIn').addEventListener('input', onPriceInput);
$('priceOut').addEventListener('input', onPriceInput);
$('model').addEventListener('input', updatePriceFields);
$('baseUrl').addEventListener('input', updatePriceFields);

/* ---- usage statistics ------------------------------------------------------------ */

async function renderUsage() {
  const log = (await chrome.storage.local.get(USAGE_KEY))[USAGE_KEY] || [];
  const box = $('usageStats');
  if (!log.length) { box.innerHTML = '<small>No analyses yet. Stats appear here after your first one.</small>'; return; }

  const now = Date.now(), day = 86400000;
  const periods = [
    ['Today', log.filter(e => e.at >= startOfToday())],
    ['Last 7 days', log.filter(e => e.at >= now - 7 * day)],
    ['Last 30 days', log.filter(e => e.at >= now - 30 * day)],
    ['All time', log]
  ];
  const costCell = s => s.costKnown ? formatCost(s.cost) + (s.costKnown < s.count ? '*' : '') : '–';
  const row = (label, s) => `<tr><td>${escapeHtml(label)}</td><td>${s.count}</td><td>${formatTokens(s.input)}</td><td>${formatTokens(s.output)}</td><td>${formatTokens(s.input + s.output)}</td><td>${costCell(s)}</td></tr>`;
  const head = first => `<tr><th>${first}</th><th>Analyses</th><th>Input</th><th>Output</th><th>Total tokens</th><th>Cost</th></tr>`;

  const byModel = new Map();
  for (const e of log) {
    const k = e.model || '(unknown)';
    if (!byModel.has(k)) byModel.set(k, []);
    byModel.get(k).push(e);
  }
  const models = [...byModel.entries()].map(([m, es]) => [m, summarize(es)]).sort((a, b) => b[1].count - a[1].count);
  const anyPartial = periods.some(([, es]) => { const s = summarize(es); return s.costKnown && s.costKnown < s.count; });

  box.innerHTML = `
    <div class="table-wrap"><table class="stats">${head('Period')}${periods.map(([l, es]) => row(l, summarize(es))).join('')}</table></div>
    <h3>By model (all time)</h3>
    <div class="table-wrap"><table class="stats">${head('Model')}${models.map(([m, s]) => row(m, s)).join('')}</table></div>
    <small>${anyPartial ? '* Some analyses had no known price (free tier or no price set), so the cost covers only the priced ones. ' : ''}Cached results don't use tokens and aren't counted.</small>`;
}

$('resetUsage').addEventListener('click', async () => {
  if (!confirm('Delete all usage statistics? This cannot be undone.')) return;
  await chrome.storage.local.remove(USAGE_KEY);
  renderUsage();
  setStatus('Usage statistics reset.', 'ok');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[USAGE_KEY]) renderUsage();
});

function updateProviderUi() {
  const p = $('provider').value;
  $('effortField').classList.toggle('hidden', p !== 'anthropic');
  $('tempField').classList.toggle('hidden', p === 'anthropic');
  $('baseUrlHint').innerHTML = {
    openai: 'For OpenAI-compatible servers include the <code>/v1</code> suffix (e.g. <code>http://localhost:11434/v1</code>).',
    anthropic: 'Usually <code>https://api.anthropic.com</code> (the extension appends <code>/v1/messages</code>).',
    gemini: 'Usually <code>https://generativelanguage.googleapis.com/v1beta</code>.'
  }[p];
}

/* ---- model dropdown ----------------------------------------------------------
 * #model (text input) holds the value that gets saved. #modelSelect lists the
 * models the provider returned; choosing one writes it into #model. The last
 * option, "Custom model id…", reveals #model so any id can be typed.
 */
const CUSTOM = '__custom__';
let modelList = [];

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderModelSelect() {
  const sel = $('modelSelect');
  const current = $('model').value.trim();
  const opts = [];
  if (!modelList.length) {
    opts.push(`<option value="" disabled ${current ? '' : 'selected'}>Click "Load models" to see available models</option>`);
  }
  if (current && !modelList.includes(current)) {
    // Keep the saved model visible even if it isn't in the loaded list.
    opts.push(`<option value="${escapeHtml(current)}" selected>${escapeHtml(current)}${modelList.length ? ' (not in provider list)' : ''}</option>`);
  }
  for (const m of modelList) {
    opts.push(`<option value="${escapeHtml(m)}" ${m === current ? 'selected' : ''}>${escapeHtml(m)}</option>`);
  }
  opts.push(`<option value="${CUSTOM}">Custom model id…</option>`);
  sel.innerHTML = opts.join('');
  $('model').classList.add('hidden');
}

function setModelList(list = []) {
  modelList = [...new Set(list)].sort((a, b) => a.localeCompare(b));
  renderModelSelect();
}

function setModel(id) {
  $('model').value = id || '';
  renderModelSelect();
  updatePriceFields();
}

$('modelSelect').addEventListener('change', e => {
  if (e.target.value === CUSTOM) {
    $('model').classList.remove('hidden');
    $('model').value = '';
    $('model').focus();
  } else {
    $('model').value = e.target.value;
    $('model').classList.add('hidden');
  }
  updatePriceFields();
});

function originPattern(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

/** Must be called directly from a user gesture (click/submit). */
async function ensureHostPermission(url) {
  const pattern = originPattern(url);
  if (!pattern) throw new Error('Base URL is not a valid URL');
  if (/^https:\/\/leetcode\.com\//.test(pattern)) return true;
  const has = await chrome.permissions.contains({ origins: [pattern] });
  if (has) return true;
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (!granted) throw new Error(`Permission to contact ${pattern} was denied. The extension can't reach your model without it.`);
  return true;
}

async function load() {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
  const s = { ...DEFAULTS, ...stored };
  writeForm(s);
  setModelList([]);
  // If this provider was already set up (permission granted), fill the dropdown right away.
  const pattern = originPattern(s.baseUrl);
  const ready = pattern && (s.apiKey || isLocalUrl(s.baseUrl));
  if (ready && await chrome.permissions.contains({ origins: [pattern] })) {
    try { await loadModels(s, { quiet: true }); } catch { /* keep the saved model; user can click Load models */ }
  }
}

$('preset').addEventListener('change', e => {
  const p = PRESETS[e.target.value];
  if (!p) return;
  const cur = readForm();
  writeForm({ ...cur, provider: p.provider, baseUrl: p.baseUrl, model: p.model, apiKey: 'apiKey' in p ? p.apiKey : cur.apiKey });
  setModelList(p.suggestions || []);
  if (!p.model) setStatus(p.provider === 'openai' && !isLocalUrl(p.baseUrl) || p.provider === 'gemini'
    ? 'Paste your API key, then click "Load models" (or just Save: a default model is picked).'
    : 'Click "Load models" to pick a model.', '');
});

/** Ask the provider for its models; fills the dropdown. Returns the suggested default. */
async function loadModels(s, { quiet = false } = {}) {
  if (!quiet) setStatus('Loading models…');
  const res = await chrome.runtime.sendMessage({ type: 'list-models', settings: s });
  if (!res?.ok) throw new Error('Could not load models: ' + (res?.error || 'unknown error'));
  setModelList(res.models);
  if (!quiet) setStatus(`Found ${res.models.length} model${res.models.length === 1 ? '' : 's'}. Choose one in the Model dropdown${res.suggested ? ` (suggested: ${res.suggested})` : ''}, then Save.`, 'ok');
  return res.suggested;
}

/** If the model field is empty, fill it with the provider's suggested default. */
async function fillModelIfEmpty(s) {
  if (s.model || s.provider === 'anthropic' && !s.apiKey) return s;
  const suggested = await loadModels(s, { quiet: true });
  if (!suggested) throw new Error('Your provider returned no usable models. Choose "Custom model id…" and type one.');
  setModel(suggested);
  return { ...s, model: suggested };
}

$('loadModels').addEventListener('click', async () => {
  const s = readForm();
  try {
    await ensureHostPermission(s.baseUrl);
    const suggested = await loadModels(s);
    if (suggested && (!s.model || !modelList.includes(s.model))) {
      // Empty, or the current model isn't a usable chat model for this provider.
      setModel(suggested);
      if (s.model) setStatus(`"${s.model}" isn't a usable chat model here; switched to ${suggested}. Click Save.`, 'ok');
    }
  } catch (err) {
    setStatus(err.message, 'err');
  }
});

$('provider').addEventListener('change', updateProviderUi);

$('toggleKey').addEventListener('click', () => {
  const k = $('apiKey');
  k.type = k.type === 'password' ? 'text' : 'password';
  $('toggleKey').textContent = k.type === 'password' ? 'Show' : 'Hide';
});

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  let s = readForm();
  try {
    await ensureHostPermission(s.baseUrl);
    s = await fillModelIfEmpty(s);
    await chrome.storage.local.set({ [SETTINGS_KEY]: s });
    setStatus(`Saved ✓ (model: ${s.model || 'default'})`, 'ok');
  } catch (err) {
    setStatus(err.message, 'err');
  }
});

$('test').addEventListener('click', async () => {
  let s = readForm();
  try {
    await ensureHostPermission(s.baseUrl);
    s = await fillModelIfEmpty(s);
  } catch (err) {
    setStatus(err.message, 'err');
    return;
  }
  setStatus('Testing…');
  const res = await chrome.runtime.sendMessage({ type: 'test-connection', settings: s });
  if (res?.ok) {
    const u = res.usage;
    const usageText = u && u.input != null ? ` (${(u.input || 0) + (u.output || 0)} tokens${u.cost != null ? ', ' + formatCost(u.cost) : ''})` : '';
    setStatus(res.json ? `Connected to ${res.model}: JSON output OK ✓${usageText}` : `Connected to ${res.model}, but it didn't return clean JSON. Results may fail to parse. Reply: ${res.sample}`, res.json ? 'ok' : 'err');
  } else {
    setStatus('Failed: ' + (res?.error || 'unknown error'), 'err');
  }
});

$('clearCache').addEventListener('click', async () => {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter(k => k.startsWith(CACHE_PREFIX));
  await chrome.storage.local.remove(keys);
  setStatus(`Cleared ${keys.length} cached analys${keys.length === 1 ? 'is' : 'es'}.`, 'ok');
});

$('openDashboard').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') }));
$('version').textContent = 'v' + chrome.runtime.getManifest().version;
load();
renderUsage();
