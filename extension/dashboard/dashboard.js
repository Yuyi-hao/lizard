/* Dashboard: totals, daily usage chart, current settings, per-model table,
 * saved analyses (search / view / delete), recent requests, export & import.
 * Reads everything from chrome.storage.local and re-renders on any change.
 */
'use strict';

const SETTINGS_KEY = 'lca:settings';
const CACHE_PREFIX = 'lca:result:';
const { USAGE_KEY, USAGE_MAX, summarize, formatCost, formatTokens, startOfToday, priceFor, isLocalUrl } = globalThis.LCA_PRICING;
const { esc, renderResult, handleCommonClick, upgrade } = globalThis.LCARender;

const $ = id => document.getElementById(id);
const DAY = 86400000;

let settings = {};
let usage = [];
let saved = [];
let range = 30;

/* --------------------------------------------------------------- loading */

async function loadAll() {
  const all = await chrome.storage.local.get(null);
  settings = all[SETTINGS_KEY] || {};
  usage = (all[USAGE_KEY] || []).slice().sort((a, b) => a.at - b.at);
  saved = Object.entries(all)
    .filter(([k]) => k.startsWith(CACHE_PREFIX))
    .map(([k, v]) => ({ storageKey: k, ...v }))
    .filter(v => v.result);
  renderAll();
}

function renderAll() {
  renderKpis();
  renderChart();
  renderSettings();
  renderModels();
  renderSaved();
  renderLog();
}

/* ---------------------------------------------------------------- helpers */

const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const fmtDateTime = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const costCell = s => (s.costKnown ? formatCost(s.cost) + (s.costKnown < s.count ? '*' : '') : '–');
const bigO = s => (s ? `<span class="bigo">${esc(s)}</span>` : '–');

function infoOf(entry) {
  // Analyses saved before v1.0.6 have no `info`; fall back to what the key holds.
  const i = entry.info || {};
  const subId = i.submissionId || (entry.key || entry.storageKey).match(/sub:(\d+)/)?.[1] || null;
  return {
    title: i.problemTitle || (subId ? `Submission ${subId}` : 'Saved analysis'),
    frontendId: i.frontendId || null,
    difficulty: i.difficulty || null,
    tags: i.tags || [],
    lang: i.lang || entry.result?.improved?.language || '',
    status: i.status || null,
    url: i.url || (subId ? `https://leetcode.com/submissions/detail/${subId}/` : null),
    subId
  };
}

/* ------------------------------------------------------------------ KPIs */

function renderKpis() {
  const all = summarize(usage);
  const today = summarize(usage.filter(e => e.at >= startOfToday()));
  const problems = new Set(saved.map(s => s.info?.slug || s.storageKey)).size;
  const tiles = [
    ['Analyses', all.count.toLocaleString(), `${today.count} today`],
    ['Tokens used', formatTokens(all.input + all.output), `${formatTokens(all.input)} in · ${formatTokens(all.output)} out`],
    ['Cost', all.costKnown ? formatCost(all.cost) : '–', all.costKnown < all.count ? `${all.count - all.costKnown} unpriced (free tier / no price)` : 'all runs priced'],
    ['Today', formatTokens(today.input + today.output), today.costKnown ? `${formatCost(today.cost)} today` : 'tokens today'],
    ['Saved analyses', saved.length.toLocaleString(), 'load free on revisit'],
    ['Problems', problems.toLocaleString(), 'with a saved analysis']
  ];
  $('kpis').innerHTML = tiles.map(([l, v, n]) =>
    `<div class="kpi"><div class="label">${esc(l)}</div><div class="value" title="${esc(v)}">${esc(v)}</div><div class="note">${esc(n)}</div></div>`).join('');
}

/* ----------------------------------------------------------------- chart */

function dailySeries(days) {
  const start = startOfToday() - (days - 1) * DAY;
  const buckets = new Map();
  for (let i = 0; i < days; i++) {
    const t = start + i * DAY;
    buckets.set(dayKey(t), { t, entries: [] });
  }
  for (const e of usage) {
    if (e.at < start) continue;
    buckets.get(dayKey(e.at))?.entries.push(e);
  }
  return [...buckets.values()].map(b => ({ t: b.t, ...summarize(b.entries) }));
}

function niceMax(v) {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function renderChart() {
  const data = dailySeries(range);
  $('chartTitle').textContent = `Tokens per day · last ${range} days`;
  const W = 1040, H = 260, L = 56, R = 12, T = 12, B = 30;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...data.map(d => d.input + d.output)));
  const band = iw / data.length;
  const bw = Math.max(2, Math.min(28, band * 0.62));
  const y = v => T + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => f * max);
  const labelEvery = range <= 7 ? 1 : range <= 30 ? 5 : 15;
  const total = data.reduce((s, d) => s + d.input + d.output, 0);

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tokens used per day over the last ${range} days">`;
  svg += `<g class="grid">${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>`;
  svg += ticks.map(v => `<text class="axis-label" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${formatTokens(Math.round(v))}</text>`).join('');
  data.forEach((d, i) => {
    const v = d.input + d.output;
    const cx = L + band * i + band / 2;
    if (v > 0) {
      const top = y(v), h = T + ih - top, r = Math.min(4, bw / 2, h);
      // bar with 4px rounded data-end, square at the baseline
      svg += `<path class="bar" data-i="${i}" d="M${cx - bw / 2},${T + ih} V${top + r} Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top} H${cx + bw / 2 - r} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r} V${T + ih} Z"/>`;
    }
    if (i % labelEvery === 0 || i === data.length - 1) {
      svg += `<text class="axis-label" x="${cx}" y="${H - 10}" text-anchor="middle">${esc(fmtDate(d.t))}</text>`;
    }
  });
  svg += `<line class="baseline" x1="${L}" x2="${W - R}" y1="${T + ih}" y2="${T + ih}"/>`;
  // hit targets wider than the bars, full height
  data.forEach((d, i) => { svg += `<rect class="hit" data-i="${i}" x="${L + band * i}" y="${T}" width="${band}" height="${ih}"/>`; });
  if (!total) svg += `<text class="empty" x="${L + iw / 2}" y="${T + ih / 2}" text-anchor="middle">No analyses in this period yet</text>`;
  svg += `</svg>`;
  $('chart').innerHTML = svg;

  const chartEl = $('chart'), tip = $('tooltip');
  chartEl.onmousemove = e => {
    const hit = e.target.closest('.hit');
    chartEl.querySelectorAll('.bar.hover').forEach(b => b.classList.remove('hover'));
    if (!hit) { tip.hidden = true; return; }
    const d = data.at(Number(hit.dataset.i));
    chartEl.querySelector(`.bar[data-i="${hit.dataset.i}"]`)?.classList.add('hover');
    tip.innerHTML = `<div class="t">${esc(new Date(d.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</div>
      <div class="r"><span>Analyses</span><span>${d.count}</span></div>
      <div class="r"><span>Input tokens</span><span>${d.input.toLocaleString()}</span></div>
      <div class="r"><span>Output tokens</span><span>${d.output.toLocaleString()}</span></div>
      <div class="r"><span>Cost</span><span>${d.costKnown ? formatCost(d.cost) : '–'}</span></div>`;
    tip.hidden = false;
    const card = chartEl.closest('.card').getBoundingClientRect();
    const x = e.clientX - card.left + 14, yPos = e.clientY - card.top + 14;
    tip.style.left = Math.min(x, card.width - tip.offsetWidth - 8) + 'px';
    tip.style.top = yPos + 'px';
  };
  chartEl.onmouseleave = () => { tip.hidden = true; chartEl.querySelectorAll('.bar.hover').forEach(b => b.classList.remove('hover')); };
}

document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
  range = Number(b.dataset.range);
  document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
  renderChart();
}));

/* -------------------------------------------------------------- settings */

function renderSettings() {
  const s = settings;
  if (!s.provider && !s.model) {
    $('settingsList').innerHTML = `<dt>Status</dt><dd>Not configured yet. <button class="link" data-open="settings">Open settings</button></dd>`;
    return;
  }
  const providerName = { openai: 'OpenAI-compatible', anthropic: 'Anthropic', gemini: 'Google Gemini' }[s.provider] || s.provider;
  const key = s.apiKey ? `•••• ${esc(s.apiKey.slice(-4))}` : (isLocalUrl(s.baseUrl) ? 'not needed (local)' : '<span style="color:var(--err)">missing</span>');
  const p = priceFor(s, s.model);
  const price = isLocalUrl(s.baseUrl) ? '$0 (local)' : p ? `$${p.in} in / $${p.out} out per 1M${p.source === 'default' ? ' (list price)' : ''}` : 'not set';
  const rows = [
    ['Provider', esc(providerName)],
    ['Base URL', `<code>${esc(s.baseUrl || '')}</code>`],
    ['Model', `<code>${esc(s.model || '(auto)')}</code>`],
    ['API key', key],
    ['Price', esc(price)],
    s.provider === 'anthropic' ? ['Effort', esc(s.anthropicEffort || 'not sent')] : ['Temperature', esc(String(s.temperature ?? 0.2))],
    ['JSON mode', s.jsonMode === false ? 'off' : 'on'],
    ['Auto-analyze', s.autoAnalyze ? 'on' : 'off'],
    ['Extra instructions', s.extraInstructions ? esc(s.extraInstructions) : '<span class="muted">none</span>']
  ];
  $('settingsList').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

/* ---------------------------------------------------------------- models */

function renderModels() {
  const by = new Map();
  for (const e of usage) {
    const k = e.model || '(unknown)';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  }
  const rows = [...by.entries()].map(([m, es]) => ({ m, s: summarize(es), last: Math.max(...es.map(e => e.at)) }))
    .sort((a, b) => b.s.count - a.s.count);
  $('modelTable').innerHTML = `<thead><tr><th>Model</th><th class="num">Analyses</th><th class="num">Tokens</th><th class="num">Cost</th><th class="num">Last used</th></tr></thead><tbody>${
    rows.length ? rows.map(r => `<tr><td><code>${esc(r.m)}</code></td><td class="num">${r.s.count}</td><td class="num">${formatTokens(r.s.input + r.s.output)}</td><td class="num">${costCell(r.s)}</td><td class="num">${esc(fmtDate(r.last))}</td></tr>`).join('')
      : '<tr class="empty-row"><td colspan="5">No usage recorded yet.</td></tr>'}</tbody>`;
}

/* ----------------------------------------------------------------- saved */

function filteredSaved() {
  const q = $('search').value.trim().toLowerCase();
  const verdict = $('verdictFilter').value;
  let list = saved.map(e => ({ e, i: infoOf(e) }));
  if (q) {
    list = list.filter(({ e, i }) => [i.title, i.frontendId, i.lang, i.difficulty, ...(i.tags || []), e.meta?.model,
      ...(e.result?.approach?.current || [])].filter(Boolean).join(' ').toLowerCase().includes(q));
  }
  if (verdict === 'accepted') list = list.filter(({ i }) => /accepted/i.test(i.status || ''));
  if (verdict === 'failed') list = list.filter(({ i }) => i.status && !/accepted/i.test(i.status));
  const sort = $('sortBy').value;
  const at = x => x.e.meta?.at || 0;
  list.sort(sort === 'old' ? (a, b) => at(a) - at(b)
    : sort === 'problem' ? (a, b) => a.i.title.localeCompare(b.i.title)
      : sort === 'cost' ? (a, b) => (b.e.meta?.usage?.cost || 0) - (a.e.meta?.usage?.cost || 0)
        : (a, b) => at(b) - at(a));
  return list;
}

function renderSaved() {
  const list = filteredSaved();
  $('savedCount').textContent = `· ${list.length}${list.length !== saved.length ? ` of ${saved.length}` : ''}`;
  const rows = list.map(({ e, i }) => {
    const r = upgrade(e.result, e.info?.status) || {};
    const review = r.verdict?.status;
    const verdict = i.status ? `<span class="pill ${/accepted/i.test(i.status) ? 'ok' : 'err'}">${esc(i.status)}</span>` : '<span class="muted">–</span>';
    const u = e.meta?.usage;
    return `<tr class="clickable" data-key="${esc(e.storageKey)}">
      <td>${esc(e.meta?.at ? fmtDateTime(e.meta.at) : '–')}</td>
      <td class="wrap">${i.frontendId ? `<span class="muted">${esc(i.frontendId)}.</span> ` : ''}${esc(i.title)}</td>
      <td>${i.difficulty ? `<span class="diff-${esc(i.difficulty)}">${esc(i.difficulty)}</span>` : '<span class="muted">–</span>'}</td>
      <td>${esc(i.lang || '–')}</td>
      <td>${verdict}</td>
      <td>${review ? `<span class="pill review-${review.toLowerCase()}">${esc(review)}</span>` : '–'}</td>
      <td>${bigO(r.time?.current)}</td>
      <td>${bigO(r.space?.current)}</td>
      <td><code>${esc(e.meta?.model || '–')}</code></td>
      <td class="num">${u?.cost != null ? formatCost(u.cost) : '–'}</td>
      <td><div class="row-actions">
        <button type="button" data-view="${esc(e.storageKey)}">View</button>
        ${i.url ? `<a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">Open</a>` : ''}
        <button type="button" class="danger" data-del="${esc(e.storageKey)}" aria-label="Delete">Delete</button>
      </div></td></tr>`;
  }).join('');
  $('savedTable').innerHTML = `<thead><tr><th>Saved</th><th>Problem</th><th>Difficulty</th><th>Language</th><th>Verdict</th><th>Review</th><th>Time</th><th>Space</th><th>Model</th><th class="num">Cost</th><th></th></tr></thead><tbody>${
    rows || `<tr class="empty-row"><td colspan="11">${saved.length ? 'Nothing matches your search.' : 'No saved analyses yet. Analyze a submission on LeetCode and it shows up here.'}</td></tr>`}</tbody>`;
}

$('savedTable').addEventListener('click', async e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    if (!confirm('Delete this saved analysis?')) return;
    await chrome.storage.local.remove(del.dataset.del);
    return;
  }
  if (e.target.closest('a')) return;
  const row = e.target.closest('[data-view]') || e.target.closest('tr.clickable');
  const key = row?.dataset.view || row?.dataset.key;
  if (key) openViewer(key);
});
['search', 'verdictFilter', 'sortBy'].forEach(id => $(id).addEventListener('input', renderSaved));

/* ---------------------------------------------------------------- viewer */

let viewerRoot = null;
let viewerUrl = null;  // LeetCode link of the analysis currently shown
function openViewer(storageKey) {
  const entry = saved.find(s => s.storageKey === storageKey);
  if (!entry) return;
  const i = infoOf(entry);
  $('viewerTitle').textContent = `${i.frontendId ? i.frontendId + '. ' : ''}${i.title}`;
  $('viewerSub').textContent = [i.difficulty, i.lang, i.status, entry.meta?.at && `saved ${fmtDateTime(entry.meta.at)}`].filter(Boolean).join(' · ');
  viewerUrl = i.url;
  const open = $('viewerOpen');
  if (i.url) { open.href = i.url; open.hidden = false; } else open.hidden = true;

  if (!viewerRoot) {
    const host = document.createElement('div');
    viewerRoot = host.attachShadow({ mode: 'open' });
    viewerRoot.innerHTML = `<style>${globalThis.LCA_STYLES}</style><div id="mount"></div>`;
    viewerRoot.addEventListener('click', e => {
      if (handleCommonClick(e, viewerRoot)) return;
      const t = e.target.closest('[data-act]');
      if (!t) return;
      e.preventDefault();
      if (t.dataset.act === 'settings') chrome.runtime.openOptionsPage();
      if (t.dataset.act === 'dashboard') $('viewer').close();
      if (t.dataset.act === 'reanalyze' && viewerUrl) window.open(viewerUrl, '_blank', 'noopener');
    });
    $('viewerHost').appendChild(host);
  }
  viewerRoot.host.setAttribute('data-theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  viewerRoot.getElementById('mount').innerHTML =
    `<div class="panel">${renderResult(upgrade(entry.result, entry.info?.status), { ...entry.meta, cached: true })}</div>`;
  $('viewer').showModal();
}
$('viewerClose').addEventListener('click', () => $('viewer').close());
$('viewer').addEventListener('click', e => { if (e.target === $('viewer')) $('viewer').close(); });

/* ------------------------------------------------------------ recent log */

function renderLog() {
  const recent = usage.slice(-20).reverse();
  const srcText = { provider: 'charged', estimate: 'estimate', local: 'local' };
  $('logTable').innerHTML = `<thead><tr><th>When</th><th>Problem</th><th>Model</th><th class="num">Input</th><th class="num">Output</th><th class="num">Cost</th></tr></thead><tbody>${
    recent.length ? recent.map(e => `<tr><td>${esc(fmtDateTime(e.at))}</td><td class="wrap">${esc(e.problem || '–')}</td><td><code>${esc(e.model || '–')}</code></td>
      <td class="num">${e.input != null ? e.input.toLocaleString() : '–'}</td><td class="num">${e.output != null ? e.output.toLocaleString() : '–'}</td>
      <td class="num">${e.cost != null ? `${formatCost(e.cost)} <span class="muted small">${srcText[e.costSource] || ''}</span>` : '–'}</td></tr>`).join('')
      : '<tr class="empty-row"><td colspan="6">No requests yet.</td></tr>'}</tbody>`;
}

/* ------------------------------------------------------- export / import */

$('exportBtn').addEventListener('click', () => {
  const { apiKey, ...safeSettings } = settings;  // never export the key
  const data = {
    format: 'lca-backup', version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(),
    settings: safeSettings, usage,
    saved
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lizard-backup-${dayKey(Date.now())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

$('importFile').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== 'lca-backup') throw new Error('Not a Lizard backup file.');
    const patch = {};
    let added = 0;
    for (const s of data.saved || []) {
      if (!s.storageKey?.startsWith(CACHE_PREFIX) || !s.result) continue;
      if (!saved.some(x => x.storageKey === s.storageKey)) added++;
      const { storageKey, ...value } = s;
      patch[storageKey] = value;
    }
    const seen = new Set(usage.map(u => `${u.at}|${u.model}`));
    const merged = usage.concat((data.usage || []).filter(u => u && u.at && !seen.has(`${u.at}|${u.model}`)))
      .sort((a, b) => a.at - b.at)
      .slice(-USAGE_MAX);  // same cap the background applies
    patch[USAGE_KEY] = merged;
    await chrome.storage.local.set(patch);
    alert(`Imported ${added} new saved analys${added === 1 ? 'is' : 'es'} and ${merged.length - usage.length} usage records. Settings were not changed.`);
  } catch (err) {
    alert('Import failed: ' + err.message);
  }
});

/* ------------------------------------------------------------- the rest */

$('clearSaved').addEventListener('click', async () => {
  if (!saved.length || !confirm(`Delete all ${saved.length} saved analyses? Usage statistics are kept.`)) return;
  await chrome.storage.local.remove(saved.map(s => s.storageKey));
});
$('resetUsage').addEventListener('click', async () => {
  if (!usage.length || !confirm('Reset all usage statistics? Saved analyses are kept.')) return;
  await chrome.storage.local.remove(USAGE_KEY);
});
for (const id of ['settingsBtn', 'editSettings']) $(id).addEventListener('click', () => chrome.runtime.openOptionsPage());
document.addEventListener('click', e => { if (e.target.closest('[data-open="settings"]')) chrome.runtime.openOptionsPage(); });

chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'local') loadAll(); });

$('version').textContent = 'v' + chrome.runtime.getManifest().version;
loadAll();
