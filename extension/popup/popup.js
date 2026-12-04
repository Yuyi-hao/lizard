'use strict';

const SETTINGS_KEY = 'lca:settings';
const CACHE_PREFIX = 'lca:result:';
const { USAGE_KEY, summarize, formatCost, formatTokens, startOfToday, isLocalUrl } = globalThis.LCA_PRICING;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function statBlock(s) {
  return `<div class="big">${s.count} <span class="small">analys${s.count === 1 ? 'is' : 'es'}</span></div>
    <div class="small">${formatTokens(s.input + s.output)} tokens${s.costKnown ? ` · ${formatCost(s.cost)}` : ''}</div>`;
}

async function render() {
  const all = await chrome.storage.local.get(null);
  const s = all[SETTINGS_KEY] || {};
  const usage = all[USAGE_KEY] || [];

  const provider = { openai: 'OpenAI-compatible', anthropic: 'Anthropic', gemini: 'Gemini' }[s.provider] || '–';
  let host = '';
  try { host = new URL(s.baseUrl).host; } catch { /* not configured */ }
  const keyOk = s.apiKey || isLocalUrl(s.baseUrl);
  $('setup').innerHTML = s.provider ? `
    <div class="row"><span>Provider</span><span>${esc(provider)}${host ? ` · ${esc(host)}` : ''}</span></div>
    <div class="row"><span>Model</span><span><code>${esc(s.model || '(auto)')}</code></span></div>
    ${keyOk ? '' : '<div class="row warn"><span>API key</span><span>missing</span></div>'}`
    : '<div class="warn">Not set up yet. Open Settings to choose a model.</div>';

  $('today').innerHTML = statBlock(summarize(usage.filter(e => e.at >= startOfToday())));
  $('alltime').innerHTML = statBlock(summarize(usage));

  const savedList = Object.entries(all).filter(([k]) => k.startsWith(CACHE_PREFIX)).map(([, v]) => v)
    .sort((a, b) => (b.meta?.at || 0) - (a.meta?.at || 0));
  const last = savedList[0];
  $('last').innerHTML = last
    ? `<div class="h">Last analysis · ${savedList.length} saved</div>
       ${last.info?.url ? `<a href="${esc(last.info.url)}" target="_blank" rel="noopener">${esc(last.info.problemTitle || 'Open on LeetCode')}</a>` : `<span>${esc(last.info?.problemTitle || 'Saved analysis')}</span>`}
       <div class="muted">${esc([last.result?.time?.current && `Time ${last.result.time.current}`, last.result?.space?.current && `Space ${last.result.space.current}`, last.meta?.model].filter(Boolean).join(' · '))}</div>`
    : '<div class="h">No analyses yet</div><div class="muted">Open a submission on leetcode.com and click <b>AI Analyze</b>.</div>';
}

$('dashboard').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  window.close();
});
$('settings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
$('version').textContent = 'v' + chrome.runtime.getManifest().version;
render();
