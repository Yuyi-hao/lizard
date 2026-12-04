/* Lizard: content script.
 * Watches LeetCode's SPA for a submission result panel and adds an "Analyze" button
 * next to LeetCode's own one (which is left untouched). Clicking it opens an
 * "Analyze" tab in LeetCode's tab strip; the tab's body is an overlay of our own
 * (outside React's tree) positioned over the tabset's content area. The analysis is
 * rendered there in a shadow-DOM panel.
 */
(() => {
  'use strict';
  if (globalThis.__lcaLoaded) return;
  globalThis.__lcaLoaded = true;

  const SETTINGS_KEY = 'lca:settings';
  const CACHE_PREFIX = 'lca:result:';
  // LeetCode submissionDetails.statusCode -> verdict, used when the page doesn't show it.
  const STATUS_NAMES = { 10: 'Accepted', 11: 'Wrong Answer', 12: 'Memory Limit Exceeded', 13: 'Output Limit Exceeded',
    14: 'Time Limit Exceeded', 15: 'Runtime Error', 16: 'Internal Error', 20: 'Compile Error' };
  const CACHE_MAX = 1000;  // saved analyses kept (oldest pruned); ~5–15 KB each

  let settings = { autoAnalyze: false, model: '' };
  const state = {
    key: null,          // identifies the submission being shown
    host: null,         // shadow host element (inside the pane)
    root: null,         // shadow root
    pane: null,         // fixed overlay acting as the tab body
    port: null,         // active background port
    status: 'idle',     // idle | loading | done | error
    result: null, meta: null, error: null, raw: '',
    tabOpen: false,     // our tab button exists in the strip
    tabActive: false,   // our tab is the visible one
    tabsetPath: null,   // flexlayout path of the tabset we live in, e.g. "/ts0"
    nativeSel: null,    // LeetCode's selected tab when ours was activated
    progress: ''        // loading message shown in the tab
  };

  chrome.storage.local.get(SETTINGS_KEY).then(r => { settings = { ...settings, ...(r[SETTINGS_KEY] || {}) }; scan(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) {
      settings = { ...settings, ...(changes[SETTINGS_KEY].newValue || {}) };
      if (state.status === 'idle') render();
    }
  });

  /* ------------------------------------------------------------ utilities */

  const { esc, sparkle, codeBlock, normalizeResult, upgrade, renderResult, handleCommonClick } = globalThis.LCARender;

  function slugFromUrl() {
    return (location.pathname.match(/\/problems\/([^/]+)/) || [])[1] || null;
  }
  function submissionIdFromUrl() {
    return (location.pathname.match(/\/submissions\/(\d+)/) || [])[1] || null;
  }
  function isDark() {
    const de = document.documentElement;
    return de.classList.contains('dark') || de.dataset.theme === 'dark' || de.style.colorScheme === 'dark';
  }

  async function sha(text) {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  }

  /* -------------------------------------------------------------- GraphQL */

  async function gql(query, variables) {
    const csrf = (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || '';
    const res = await fetch('/graphql/', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', 'x-csrftoken': csrf },
      body: JSON.stringify({ query, variables })
    });
    if (!res.ok) throw new Error('GraphQL HTTP ' + res.status);
    const j = await res.json();
    if (j.errors?.length && !j.data) throw new Error(j.errors[0].message);
    return j.data;
  }

  async function fetchQuestion(slug) {
    try {
      const d = await gql(`query q($titleSlug: String!) {
        question(titleSlug: $titleSlug) { questionFrontendId title difficulty content topicTags { name } }
      }`, { titleSlug: slug });
      const q = d?.question;
      if (!q) return null;
      return { frontendId: q.questionFrontendId, title: q.title, difficulty: q.difficulty, contentHtml: q.content, tags: (q.topicTags || []).map(t => t.name) };
    } catch (e) {
      console.warn('[LCA] question query failed', e);
      return null;
    }
  }

  async function fetchSubmission(id) {
    const full = `query s($submissionId: Int!) { submissionDetails(submissionId: $submissionId) {
      runtimeDisplay runtimePercentile memoryDisplay memoryPercentile code statusCode
      lang { name verboseName } totalCorrect totalTestcases
      lastTestcase codeOutput expectedOutput runtimeError compileError } }`;
    const minimal = `query s($submissionId: Int!) { submissionDetails(submissionId: $submissionId) {
      runtimeDisplay runtimePercentile memoryDisplay memoryPercentile code lang { name verboseName } } }`;
    for (const q of [full, minimal]) {
      try {
        const d = await gql(q, { submissionId: Number(id) });
        if (d?.submissionDetails) return d.submissionDetails;
      } catch (e) {
        console.warn('[LCA] submission query failed', e);
      }
    }
    return null;
  }

  /* ---------------------------------------------------------- DOM scraping */

  function findResultEl() {
    return document.querySelector('span[data-e2e-locator="submission-result"]');
  }

  function findHeaderRow(resultEl) {
    // span -> status line -> left column -> header row (flex justify-between)
    let el = resultEl;
    for (let i = 0; i < 6 && el; i++) {
      el = el.parentElement;
      if (el && el.classList.contains('justify-between') && el.classList.contains('w-full')) return el;
    }
    return resultEl.parentElement?.parentElement?.parentElement || null;
  }

  function scopeOf(resultEl) {
    return resultEl.closest('.overflow-y-auto') || resultEl.closest('[class*="flexlayout__tab"]') || document;
  }

  function scrapeDom(resultEl) {
    const scope = scopeOf(resultEl);
    const out = { status: resultEl.textContent.trim() };

    const tc = resultEl.parentElement?.textContent.match(/(\d+)\s*\/\s*(\d+)\s*testcases/i);
    if (tc) { out.totalCorrect = Number(tc[1]); out.totalTestcases = Number(tc[2]); }

    const codeEl = scope.querySelector('pre code[class*="language-"]');
    if (codeEl) {
      const clone = codeEl.cloneNode(true);
      clone.querySelectorAll('.linenumber, .react-syntax-highlighter-line-number').forEach(n => n.remove());
      out.code = clone.textContent.replace(/ /g, ' ');
      out.lang = (codeEl.className.match(/language-([\w+#-]+)/) || [])[1];
    }
    // "Code | Python3" label
    for (const d of scope.querySelectorAll('div')) {
      if (d.firstChild?.nodeType === 3 && d.firstChild.textContent.trim() === 'Code' && d.childElementCount === 1) {
        out.langLabel = d.lastChild?.textContent?.trim();
        break;
      }
    }
    for (const label of ['Runtime', 'Memory']) {
      const lab = [...scope.querySelectorAll('div')].find(d => d.childElementCount === 0 && d.textContent.trim() === label);
      const card = lab?.closest('.group') || lab?.parentElement?.parentElement?.parentElement;
      const nums = card ? [...card.querySelectorAll('span')].filter(s => /font-semibold/.test(s.className)) : [];
      if (nums.length >= 1) {
        const unit = nums[0].nextElementSibling?.textContent?.trim() || '';
        out[label.toLowerCase()] = `${nums[0].textContent.trim()} ${unit}`.trim();
      }
      if (nums.length >= 2) out[label.toLowerCase() + 'Percentile'] = parseFloat(nums[1].textContent);
    }
    return out;
  }

  async function gatherContext() {
    const resultEl = findResultEl();
    const slug = slugFromUrl();
    const id = submissionIdFromUrl();
    const dom = resultEl ? scrapeDom(resultEl) : {};
    const [question, sub] = await Promise.all([
      slug ? fetchQuestion(slug) : null,
      id ? fetchSubmission(id) : null
    ]);
    const submission = {
      id,
      status: dom.status || STATUS_NAMES[sub?.statusCode] || null,
      code: sub?.code || dom.code || '',
      lang: sub?.lang?.name || dom.lang,
      langLabel: sub?.lang?.verboseName || dom.langLabel,
      runtime: sub?.runtimeDisplay || dom.runtime,
      runtimePercentile: sub?.runtimePercentile ?? dom.runtimePercentile ?? null,
      memory: sub?.memoryDisplay || dom.memory,
      memoryPercentile: sub?.memoryPercentile ?? dom.memoryPercentile ?? null,
      totalCorrect: sub?.totalCorrect ?? dom.totalCorrect,
      totalTestcases: sub?.totalTestcases ?? dom.totalTestcases,
      lastTestcase: sub?.lastTestcase || '',
      codeOutput: sub?.codeOutput || '',
      expectedOutput: sub?.expectedOutput || '',
      runtimeError: sub?.runtimeError || '',
      compileError: sub?.compileError || ''
    };
    if (!submission.code.trim()) throw new Error('Could not read the submitted code from this page.');
    return {
      problem: question || { slug, title: document.title.replace(/ - LeetCode$/, '') },
      submission
    };
  }

  /* ---------------------------------------------------------------- cache */

  /** What the dashboard needs to list and link a saved analysis (no code, no statement). */
  function savedInfo(ctx) {
    const p = ctx.problem || {}, s = ctx.submission || {};
    const slug = p.slug || slugFromUrl();
    return {
      problemTitle: p.title || slug || 'Unknown problem',
      frontendId: p.frontendId || null,
      slug,
      difficulty: p.difficulty || null,
      tags: p.tags || [],
      submissionId: s.id || null,
      url: slug ? `https://leetcode.com/problems/${slug}/${s.id ? `submissions/${s.id}/` : ''}` : location.href,
      lang: s.langLabel || s.lang || null,
      status: s.status || null,
      runtime: s.runtime || null, runtimePercentile: s.runtimePercentile ?? null,
      memory: s.memory || null, memoryPercentile: s.memoryPercentile ?? null
    };
  }

  async function cacheKeyFor() {
    const id = submissionIdFromUrl();
    if (id) return 'sub:' + id;
    const resultEl = findResultEl();
    const code = resultEl ? scrapeDom(resultEl).code : '';
    return code ? 'code:' + (slugFromUrl() || '') + ':' + (await sha(code)) : null;
  }
  async function readCache(key) {
    if (!key) return null;
    const r = await chrome.storage.local.get(CACHE_PREFIX + key);
    return r[CACHE_PREFIX + key] || null;
  }
  async function writeCache(key, value) {
    if (!key) return;
    await chrome.storage.local.set({ [CACHE_PREFIX + key]: value });
    // prune oldest entries
    const all = await chrome.storage.local.get(null);
    const entries = Object.entries(all).filter(([k]) => k.startsWith(CACHE_PREFIX));
    if (entries.length > CACHE_MAX) {
      entries.sort((a, b) => (a[1].meta?.at || 0) - (b[1].meta?.at || 0));
      await chrome.storage.local.remove(entries.slice(0, entries.length - CACHE_MAX).map(([k]) => k));
    }
  }

  /* ------------------------------------------------------------- analysis */


  async function analyze(force = false) {
    if (state.status === 'loading') return;
    const key = state.key;
    if (!force) {
      const cached = await readCache(key);
      if (cached) { Object.assign(state, { status: 'done', result: cached.result, meta: { ...cached.meta, cached: true } }); render(); return; }
    }
    Object.assign(state, { status: 'loading', error: null, raw: '', progress: 'Collecting submission details…' });
    render();

    let ctx;
    try {
      ctx = await gatherContext();
    } catch (e) {
      Object.assign(state, { status: 'error', error: e.message });
      render();
      return;
    }

    state.port?.disconnect();
    const port = chrome.runtime.connect({ name: 'lca' });
    state.port = port;
    port.onMessage.addListener(async msg => {
      if (state.port !== port || state.key !== key) return;
      if (msg.type === 'progress') { state.progress = msg.text; render(); }
      else if (msg.type === 'result') {
        const result = normalizeResult(msg.data, ctx);
        Object.assign(state, { status: 'done', result, meta: msg.meta });
        port.disconnect(); state.port = null;
        render();
        await writeCache(key, { key, result, meta: msg.meta, info: savedInfo(ctx) });
      } else if (msg.type === 'error') {
        Object.assign(state, { status: 'error', error: msg.error, raw: msg.raw || '' });
        port.disconnect(); state.port = null;
        render();
      }
    });
    port.onDisconnect.addListener(() => {
      if (state.port === port && state.status === 'loading') {
        Object.assign(state, { status: 'error', error: 'Connection to the extension was lost (was it reloaded?). Refresh the page and try again.' });
        state.port = null;
        render();
      }
    });
    port.postMessage({ type: 'analyze', context: ctx });
  }

  /* ------------------------------------------------------------ rendering */

  const CLOSE_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.41 12l4.3-4.29a1 1 0 10-1.42-1.42L12 10.59l-4.29-4.3a1 1 0 00-1.42 1.42l4.3 4.29-4.3 4.29a1 1 0 001.42 1.42l4.29-4.3 4.29 4.3a1 1 0 001.42-1.42z"/></svg>`;

  /* ---- "Analyze" button, placed right next to LeetCode's own (untouched) button ---- */

  function ensureButton(headerRow) {
    const container = [...headerRow.children].find(c => c.classList.contains('flex-none')) || headerRow.lastElementChild;
    if (!container || container.querySelector('#lca-btn')) return;
    const nativeBtn = container.querySelector('button[class*="bg-sd-primary"]');
    const nativeTop = nativeBtn ? [...container.children].find(c => c.contains(nativeBtn)) : null;

    const btn = document.createElement('button');
    btn.id = 'lca-btn';
    btn.type = 'button';
    btn.title = 'Analyze with your own LLM (opens an Analyze tab)';
    btn.innerHTML = `${sparkle(16, 'lcaGb')}<span style="background-image:linear-gradient(114deg,rgb(175,82,222) 8%,rgb(0,122,255) 150.58%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;font-weight:500">AI Analyze</span>`;
    btn.style.cssText = 'display:inline-flex;align-items:center;gap:4px;height:32px;padding:4px 10px;border-radius:8px;border:1px solid rgba(127,127,255,.35);background:rgba(127,127,255,.08);cursor:pointer;font-size:13px;line-height:1;white-space:nowrap;';
    btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(127,127,255,.16)'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = 'rgba(127,127,255,.08)'; });
    btn.addEventListener('click', () => {
      openTab();
      if (state.status === 'idle' || state.status === 'error') analyze(false);
    });
    container.insertBefore(btn, nativeTop ? nativeTop.nextSibling : container.firstChild);
  }

  /* ---- the tab ---------------------------------------------------------------- */

  // LeetCode's tab strip is flexlayout-react. Find the tabset that holds the
  // submission-detail ("Accepted"/"Wrong Answer"…) tab, falling back to the
  // Description tab's tabset.
  function findTabStrip() {
    const anchor = document.getElementById('submission-detail_tab') || document.getElementById('description_tab');
    const tabBtn = anchor?.closest('.flexlayout__tab_button');
    if (!tabBtn) return null;
    const path = tabBtn.getAttribute('data-layout-path') || '';
    return { strip: tabBtn.parentElement, tabsetPath: path.replace(/\/tb\d+$/, '') };
  }

  // The visible content pane of our tabset (the one we overlay).
  function visibleContentPane() {
    if (!state.tabsetPath) return null;
    const panes = document.querySelectorAll(`.flexlayout__tab[data-layout-path^="${state.tabsetPath}/t"]`);
    for (const p of panes) {
      if (p.style.display !== 'none' && p.offsetWidth > 0 && p.offsetHeight > 0) return p;
    }
    return null;
  }

  function ensureTabButton() {
    const found = findTabStrip();
    let btn = document.getElementById('lca-tab-btn');
    if (!found) { if (btn && !btn.isConnected) btn = null; return !!btn; }
    state.tabsetPath = found.tabsetPath;
    if (btn && btn.parentElement === found.strip) return true;
    btn?.previousElementSibling?.matches('[data-lca-divider]') && btn.previousElementSibling.remove();
    btn?.remove();

    const divider = document.createElement('div');
    divider.className = 'flexlayout__tabset_tab_divider';
    divider.setAttribute('data-lca-divider', '');
    btn = document.createElement('div');
    btn.id = 'lca-tab-btn';
    btn.className = `flexlayout__tab_button flexlayout__tab_button_top flexlayout__tab_button--${state.tabActive ? 'selected' : 'unselected'} flexlayout__tab_button--closable`;
    btn.innerHTML = `<div class="flexlayout__tab_button_content">
        <div class="relative flex items-center gap-1 overflow-hidden text-sm capitalize" style="max-width:150px">
          <div class="relative text-[14px] leading-[normal] p-[1px]" style="display:flex">${sparkle(14, 'lcaGt')}</div>
          <div class="relative"><div class="medium whitespace-nowrap font-medium">Analyze</div><div class="normal absolute whitespace-nowrap font-normal left-0 top-0">Analyze</div></div>
        </div>
      </div>
      <div class="flexlayout__tab_button_trailing" title="Close" data-lca-close>${CLOSE_SVG}</div>`;
    // Keep flexlayout from treating presses on our tab as drags of its own tabs.
    for (const ev of ['pointerdown', 'mousedown', 'touchstart']) btn.addEventListener(ev, e => e.stopPropagation());
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target.closest('[data-lca-close]')) closeTab();
      else activateTab();
    });
    found.strip.appendChild(divider);
    found.strip.appendChild(btn);
    return true;
  }

  function openTab() {
    state.tabOpen = true;
    if (ensureTabButton()) activateTab();
  }

  function closeTab() {
    deactivateTab();
    state.tabOpen = false;
    const btn = document.getElementById('lca-tab-btn');
    btn?.previousElementSibling?.matches('[data-lca-divider]') && btn.previousElementSibling.remove();
    btn?.remove();
  }

  function activateTab() {
    state.tabActive = true;
    state.nativeSel = nativeSelectedPath();
    ensurePane();
    updateTabLook();
    positionPane();
    render();
  }

  function deactivateTab() {
    if (!state.tabActive) return;
    state.tabActive = false;
    updateTabLook();
    if (state.pane) state.pane.style.display = 'none';
  }

  // While our tab is active, the natively selected tab should look unselected.
  // We don't touch LeetCode's elements: a <style> copies the look of an unselected tab.
  function updateTabLook() {
    const btn = document.getElementById('lca-tab-btn');
    if (btn) {
      btn.classList.toggle('flexlayout__tab_button--selected', state.tabActive);
      btn.classList.toggle('flexlayout__tab_button--unselected', !state.tabActive);
    }
    let style = document.getElementById('lca-tab-style');
    if (!state.tabActive) { style?.remove(); return; }
    const sel = `.flexlayout__tab_button--selected[data-layout-path^="${state.tabsetPath}/tb"]`;
    const ref = document.querySelector(`.flexlayout__tab_button--unselected[data-layout-path^="${state.tabsetPath}/tb"]`);
    let css = '';
    if (ref) {
      const cs = getComputedStyle(ref);
      css += `${sel}{color:${cs.color} !important;background:${cs.backgroundColor} !important;}`;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = 'lca-tab-style';
      document.head.appendChild(style);
    }
    style.textContent = css;
  }

  function paneBackground(pane) {
    // first non-transparent background inside LeetCode's pane
    let el = pane;
    for (let i = 0; i < 5 && el; i++) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'transparent' && !/rgba\(\d+,\s*\d+,\s*\d+,\s*0\)/.test(bg)) return bg;
      el = el.firstElementChild;
    }
    return isDark() ? '#262626' : '#ffffff';
  }

  function ensurePane() {
    if (state.pane?.isConnected) return;
    const pane = document.createElement('div');
    pane.id = 'lca-pane';
    pane.style.cssText = 'position:fixed;z-index:5;display:none;overflow:hidden;border-radius:0 0 8px 8px;';
    const scroller = document.createElement('div');
    scroller.style.cssText = 'height:100%;width:100%;overflow-y:auto;';
    const inner = document.createElement('div');
    inner.style.cssText = 'max-width:700px;margin:0 auto;padding:12px 16px 24px;';
    const host = document.createElement('div');
    host.id = 'lca-host';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${globalThis.LCA_STYLES}</style><div id="mount"></div>`;
    root.addEventListener('click', onPanelClick);
    inner.appendChild(host);
    scroller.appendChild(inner);
    pane.appendChild(scroller);
    document.body.appendChild(pane);
    state.pane = pane;
    state.host = host;
    state.root = root;
  }

  let observedPane = null;
  const resizeObs = new ResizeObserver(() => positionPane());
  function positionPane() {
    if (!state.pane) return;
    const target = state.tabActive ? visibleContentPane() : null;
    if (!target) { state.pane.style.display = 'none'; return; }
    if (observedPane !== target) {
      if (observedPane) resizeObs.unobserve(observedPane);
      resizeObs.observe(target);
      observedPane = target;
    }
    const r = target.getBoundingClientRect();
    Object.assign(state.pane.style, {
      display: 'block',
      left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      background: paneBackground(target)
    });
  }
  window.addEventListener('resize', positionPane);

  // Clicking any of LeetCode's tabs switches away from ours.
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.flexlayout__tab_button');
    if (b && b.id !== 'lca-tab-btn' && state.tabActive) deactivateTab();
  }, true);


  function render() {
    if (!state.root) return;
    state.host.setAttribute('data-theme', isDark() ? 'dark' : 'light');
    const mount = state.root.getElementById('mount');
    let inner = '';
    if (state.status === 'idle') {
      const hasSubmission = !!(findResultEl() || submissionIdFromUrl());
      inner = `<div class="top"><div class="chips"><span class="grad" style="font-size:14px">AI Analysis</span></div>
          <div class="actions"><button class="icon-btn" data-act="settings" title="Settings">⚙</button></div></div>
        <div class="empty">
          <div class="empty-ico">${sparkle(36, 'lcaGe')}</div>
          <div>${hasSubmission
            ? 'Analyze this submission’s approach, time &amp; space complexity, code style and language-level performance.'
            : 'Open a submission (Submissions tab) to analyze it.'}</div>
          ${hasSubmission ? `<button class="btn primary" data-act="analyze">Analyze submission</button>` : ''}
          <div class="meta">Model: ${esc(settings.model || '(not set)')} · <a href="#" data-act="settings">change</a></div>
        </div>`;
    } else if (state.status === 'loading') {
      inner = `<div class="top"><div class="chips"><span class="grad" style="font-size:13px">Preparing your solution analysis…</span></div>
        <div class="actions"><span class="meta">${esc(state.progress || '')}</span><button class="icon-btn" data-act="cancel" title="Cancel">✕</button></div></div>
        <div class="loading"><div class="shimmer" style="width:92%"></div><div class="shimmer" style="width:74%"></div><div class="shimmer" style="width:83%"></div><div class="shimmer" style="width:58%"></div></div>`;
    } else if (state.status === 'error') {
      inner = `<div class="top"><div class="chips"><span class="chip"><span class="dot bad">✕</span><span class="grad">Analysis failed</span></span></div>
</div>
        <div class="error">${esc(state.error)}</div>
        <div class="btn-row"><button class="btn primary" data-act="reanalyze">Try again</button><button class="btn" data-act="settings">Open settings</button></div>
        ${state.raw ? `<details><summary>Raw model output</summary>${codeBlock(state.raw)}</details>` : ''}`;
    } else if (state.status === 'done') {
      inner = renderResult(upgrade(state.result, findResultEl()?.textContent), state.meta);  // upgrade: results saved before v1.2.0
    }
    mount.innerHTML = `<div class="panel">${inner}</div>`;
  }

  function onPanelClick(e) {
    if (handleCommonClick(e, state.root)) return;  // copy buttons + section chips
    const t = e.target.closest('[data-act]');
    if (!t) return;
    e.preventDefault();  // links like <a href="#"> must not touch LeetCode's URL
    switch (t.dataset.act) {
      case 'analyze': analyze(false); break;
      case 'reanalyze': analyze(true); break;
      case 'settings': chrome.runtime.sendMessage({ type: 'open-options' }); break;
      case 'dashboard': chrome.runtime.sendMessage({ type: 'open-dashboard' }); break;
      case 'cancel':
        state.port?.disconnect(); state.port = null;
        Object.assign(state, { status: 'idle' }); render(); break;
    }
  }

  /* ------------------------------------------------------------- watching */

  function nativeSelectedPath() {
    if (!state.tabsetPath) return null;
    return document.querySelector(`.flexlayout__tab_button--selected[data-layout-path^="${state.tabsetPath}/tb"]`)?.getAttribute('data-layout-path') || null;
  }

  function maintainTab() {
    if (!state.tabOpen) return;
    if (!ensureTabButton()) { deactivateTab(); return; }  // tab strip gone (navigated away)
    if (!state.tabActive) return;
    // LeetCode switched tabs by itself (e.g. a new submission opened a result tab).
    if (nativeSelectedPath() !== state.nativeSel) { deactivateTab(); return; }
    updateTabLook();
    positionPane();
  }

  let scanning = false;
  async function scan() {
    if (scanning) return;
    scanning = true;
    try {
      maintainTab();
      const resultEl = findResultEl();
      if (!resultEl) return;
      const headerRow = findHeaderRow(resultEl);
      if (headerRow) ensureButton(headerRow);

      const key = await cacheKeyFor();
      if (key && key !== state.key) {
        state.port?.disconnect(); state.port = null;
        Object.assign(state, { key, status: 'idle', result: null, meta: null, error: null, raw: '' });
        const cached = await readCache(key);
        if (cached) Object.assign(state, { status: 'done', result: cached.result, meta: { ...cached.meta, cached: true } });
        render();
        if (!cached && settings.autoAnalyze) analyze(false);
      } else if (state.host?.getAttribute('data-theme') !== (isDark() ? 'dark' : 'light')) {
        render();
      }
    } finally {
      scanning = false;
    }
  }

  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(scan, 250); };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  // Theme switches toggle a class on <html> only.
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  schedule();
})();
