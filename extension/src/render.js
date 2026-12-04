/* Shared analysis renderer: turns a saved/normalized analysis into HTML.
 * Used by the LeetCode tab (content.js) and the dashboard (dashboard.js).
 * Output is meant for a shadow root that has LCA_STYLES applied.
 * Click targets it emits: [data-goto], [data-copy], [data-toggle],
 * [data-act="reanalyze"|"settings"|"dashboard"].
 *
 * Layout ("review card", fast to scan, top to bottom):
 *   verdict banner → approach → complexity (+ "Explain math" drawer) →
 *   language tuning (only when relevant) → code review / clean implementation →
 *   interview follow-up (+ "Show hint" drawer) → usage
 */
(() => {
  'use strict';
  const { renderChart, normalizeClass, LABELS } = globalThis.LCACharts;
  const { formatCost, formatTokens } = globalThis.LCA_PRICING;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rich = s => esc(s)
    .replace(/`([^`]+)`/g, '<code class="inl">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const bigO = s => {
    if (!s) return '<span class="bigo">–</span>';
    // Italicise variables like KaTeX does; keep O(, log, sqrt… upright.
    const str = String(s).trim();
    const inner = str.split(/([A-Za-z]+)/).map((part, i, arr) => {
      if (i % 2 === 0) return esc(part);
      if (part === 'O' && (arr[i + 1] || '').startsWith('(')) return part;
      if (/^(log|lg|ln|sqrt|min|max)$/i.test(part)) return part;
      return `<i>${esc(part)}</i>`;
    }).join('');
    return `<span class="bigo">${inner}</span>`;
  };

  /* ------------------------------------------------------------ normalize */

  const VERDICTS = ['OPTIMAL', 'SUBOPTIMAL', 'INCORRECT'];
  const list = v => [].concat(v || []).map(x => String(x ?? '').trim()).filter(Boolean);
  // "Array / Sliding Window" or ["Array", "Sliding Window"] -> ["Array", "Sliding Window"]
  const pattern = v => (Array.isArray(v) ? list(v) : String(v || '').split('/').map(x => x.trim()).filter(Boolean));

  function normVerdict(raw, { accepted, timeOptimal, spaceOptimal }) {
    // "sub-optimal", "Sub Optimal", "SUB_OPTIMAL" -> "SUBOPTIMAL"
    let status = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (/INCORRECT|WRONG|FAIL|NEEDSFIX|ERROR/.test(status)) status = 'INCORRECT';
    if (!VERDICTS.includes(status)) status = timeOptimal && spaceOptimal ? 'OPTIMAL' : 'SUBOPTIMAL';
    if (accepted === false) status = 'INCORRECT';  // a failed submission is never "optimal"
    return status;
  }

  /**
   * Raw model JSON -> the normalized shape every renderer uses.
   * Accepts the current schema (verdict / approach.user_pattern / complexity / code_review /
   * follow_up) and the earlier one (summary / time_complexity / code_style / improved_code).
   */
  function normalizeResult(r, ctx) {
    r = r || {};
    const sub = ctx?.submission || {};
    const isNew = !!(r.verdict || r.complexity || r.code_review || r.follow_up);
    const cx = r.complexity || {};
    const mb = cx.math_breakdown || {};

    const mk = (cur, sug, curClass, sugClass, explanation, steps) => {
      cur = cur || ''; sug = sug || cur;
      return {
        current: cur, suggested: sug,
        currentClass: normalizeClass(curClass, cur),
        suggestedClass: normalizeClass(sugClass, sug),
        explanation: explanation || '',
        steps: list(steps)
      };
    };
    const time = isNew
      ? mk(cx.time, cx.time_optimal, cx.time_class, cx.time_optimal_class, '', mb.time_steps)
      : mk(r.time_complexity?.current, r.time_complexity?.suggested, r.time_complexity?.current_class, r.time_complexity?.suggested_class, r.time_complexity?.explanation);
    const space = isNew
      ? mk(cx.space, cx.space_optimal, cx.space_class, cx.space_optimal_class, '', mb.space_steps)
      : mk(r.space_complexity?.current, r.space_complexity?.suggested, r.space_complexity?.current_class, r.space_complexity?.suggested_class, r.space_complexity?.explanation);

    const rtP = sub.runtimePercentile, memP = sub.memoryPercentile;
    const timeOptimal = time.currentClass === time.suggestedClass;
    const spaceOptimal = space.currentClass === space.suggestedClass;
    const lagging = (timeOptimal && rtP != null && rtP < 50) || (spaceOptimal && memP != null && memP < 50);
    const accepted = sub.status ? /accepted/i.test(sub.status) : undefined;
    const lo = r.language_optimization || {};

    const cr = r.code_review || {};
    const oldIc = r.improved_code || {};
    const code = isNew ? (cr.improved_code || '') : (oldIc.code || '');
    const sameAsUser = !!sub.code && code.trim() === String(sub.code).trim();
    const status = normVerdict(r.verdict?.status, { accepted, timeOptimal, spaceOptimal });

    return {
      v: 2,
      verdict: { status, headline: (r.verdict?.headline || r.summary || '').trim() },
      statusNote: r.status_note || '',
      approach: {
        current: isNew ? pattern(r.approach?.user_pattern) : list(r.approach?.current),
        suggested: isNew ? pattern(r.approach?.optimal_pattern) : list(r.approach?.suggested),
        keyIdea: r.approach?.key_idea || ''
      },
      followUp: {
        question: r.follow_up?.question || r.approach?.consider || '',
        hint: r.follow_up?.hint || ''
      },
      time, space,
      efficiencySuggestions: (isNew ? cx.suggestions : r.efficiency_suggestions) || '',
      style: {
        readability: (isNew ? cr.readability : r.code_style?.readability) || '',
        structure: (isNew ? cr.structure : r.code_style?.structure) || '',
        suggestions: (isNew ? cr.style_notes : r.code_style?.suggestions) || ''
      },
      lang: {
        applicable: !!lo.applicable || (lagging && (lo.tips || []).length > 0),
        lagging,
        diagnosis: lo.diagnosis || '',
        tips: (lo.tips || []).filter(t => t && (t.title || t.detail))
      },
      improved: {
        provided: !!code.trim() && !sameAsUser && (isNew || !!oldIc.provided),
        language: (isNew ? cr.language : oldIc.language) || sub.lang || '',
        code,
        changes: list(isNew ? cr.changes : oldIc.changes)
      },
      percentiles: { runtime: rtP, memory: memP, runtimeText: sub.runtime, memoryText: sub.memory }
    };
  }

  /**
   * Analyses saved by earlier versions were normalized to an older shape; fill in what's missing.
   * `submissionStatus` (the saved LeetCode verdict, e.g. info.status) lets a failed one show INCORRECT.
   */
  function upgrade(r, submissionStatus) {
    if (!r || r.v === 2) return r;
    const timeOptimal = r.time?.currentClass === r.time?.suggestedClass;
    const spaceOptimal = r.space?.currentClass === r.space?.suggestedClass;
    const accepted = submissionStatus ? /accepted/i.test(submissionStatus) : undefined;
    return {
      ...r,
      v: 2,
      verdict: { status: normVerdict('', { accepted, timeOptimal, spaceOptimal }), headline: r.summary || '' },
      followUp: { question: r.approach?.consider || '', hint: '' },
      time: { steps: [], ...r.time },
      space: { steps: [], ...r.space }
    };
  }

  /* -------------------------------------------------------------- pieces */

  function chip(id, label, kind) {
    const sym = { ok: '✓', warn: '!', bad: '✕', info: 'i' }[kind] || '✓';
    return `<button class="chip" data-goto="${id}"><span class="dot ${kind}">${sym}</span><span class="grad">${label}</span></button>`;
  }

  function codeBlock(code, small = false) {
    return `<div class="code-wrap"><pre class="${small ? 'small' : ''}">${esc(code)}</pre>${small ? '' : '<button class="copy" data-copy>Copy</button>'}</div>`;
  }

  function topicPath(items, cls = '') {
    if (!items.length) return '<span class="v">–</span>';
    return `<span class="path">${items.map(t => `<span class="${cls}">${esc(t)}</span>`).join(`<span class="sep ${cls}">/</span>`)}</span>`;
  }

  /** A button that shows/hides the drawer with id `drawer-<name>`. */
  function toggleButton(name, closedLabel, openLabel) {
    return `<button type="button" class="ghost-btn" data-toggle="${name}" data-closed="${esc(closedLabel)}" data-open="${esc(openLabel)}" aria-expanded="false" aria-controls="drawer-${name}">${esc(closedLabel)}</button>`;
  }

  function stepsList(steps) {
    return `<ol class="steps">${steps.map(s => `<li>${rich(s)}</li>`).join('')}</ol>`;
  }

  function complexityCard(name, c, pct, pctText, id) {
    const optimal = c.currentClass === c.suggestedClass;
    const pctHtml = pct != null ? `<span class="meta">${esc(pctText || '')}${pctText ? ' · ' : ''}beats ${Number(pct).toFixed(1)}%</span>` : '';
    return `<div class="chart-card">
      <div class="chart-head"><span class="name">${name}</span>${bigO(c.current)}</div>
      <div class="chart-body">${renderChart({ current: c.currentClass, suggested: c.suggestedClass, id })}</div>
      <div class="legend">${optimal ? `<span class="same">yours = optimal (${esc(LABELS[c.currentClass] || '')})</span>` :
        `<span>yours</span><span class="opt">optimal ${esc(LABELS[c.suggestedClass] || '')}</span>`}</div>
      ${pctHtml ? `<div style="text-align:center">${pctHtml}</div>` : ''}
    </div>`;
  }

  function usageSection(meta) {
    const u = meta?.usage;
    if (!u) return '';
    const costText = {
      provider: 'charged by provider',
      estimate: 'estimated from your price settings',
      local: 'local model, free'
    }[u.costSource];
    const t = meta.today;
    return `<div class="section usage" id="sec-usage">
      <div class="sec-title"><span class="ico">📊</span><span class="grad">Usage</span>${meta.cached ? '<span class="meta">· from the original run (cached: no new tokens used)</span>' : ''}</div>
      <div class="usage-grid">
        <div class="stat"><div class="n">${formatTokens(u.input)}</div><div class="l">input tokens</div></div>
        <div class="stat"><div class="n">${formatTokens(u.output)}</div><div class="l">output tokens</div></div>
        <div class="stat"><div class="n">${u.cost != null ? formatCost(u.cost) : '–'}</div><div class="l">${u.cost != null ? esc(costText || 'cost') : 'cost unknown'}</div></div>
      </div>
      ${u.cost == null && u.costSource == null ? `<div class="meta">No price set for this model (fine for free tiers). To track cost, set its price in <a href="#" data-act="settings">settings</a>.</div>` : ''}
      ${t && !meta.cached ? `<div class="meta">Today: ${t.count} analys${t.count === 1 ? 'is' : 'es'} · ${formatTokens(t.input + t.output)} tokens${t.costKnown ? ` · ${formatCost(t.cost)}` : ''} · full stats in the <a href="#" data-act="dashboard">dashboard</a></div>` : ''}
    </div>`;
  }

  /* -------------------------------------------------------------- render */

  function renderResult(result, meta) {
    const r = upgrade(result);
    const approachSame = r.approach.current.join('/').toLowerCase() === r.approach.suggested.join('/').toLowerCase();
    const timeOpt = r.time.currentClass === r.time.suggestedClass;
    const spaceOpt = r.space.currentClass === r.space.suggestedClass;
    const styleGood = /excellent|good/i.test(r.style.readability || 'good') && /excellent|good/i.test(r.style.structure || 'good');
    const styleKind = v => (/excellent|good/i.test(v) ? 'good' : 'warn-t');
    const showLang = r.lang.applicable || r.lang.lagging;
    const v = r.verdict.status;

    const chips = [
      chip('approach', 'Approach', approachSame ? 'ok' : 'warn'),
      chip('efficiency', 'Complexity', timeOpt && spaceOpt ? 'ok' : 'warn'),
      showLang ? chip('language', 'Language Tuning', 'warn') : '',
      chip('code', 'Code', styleGood && !r.improved.provided ? 'ok' : (r.improved.provided ? 'info' : 'warn')),
      r.followUp.question ? chip('followup', 'Follow-up', 'info') : ''
    ].join('');

    const u = meta?.usage;
    const tokTotal = u && (u.input != null || u.output != null) ? (u.input || 0) + (u.output || 0) : null;
    const metaLine = meta ? [
      esc(meta.model || ''),
      meta.ms ? `${(meta.ms / 1000).toFixed(1)}s` : '',
      tokTotal != null ? `${formatTokens(tokTotal)} tokens` : '',
      u?.cost != null ? formatCost(u.cost) : '',
      meta.cached ? 'cached' : ''
    ].filter(Boolean).join(' · ') : '';

    let html = `<div class="top">
      <div class="chips">${chips}</div>
      <div class="actions">
        <span class="meta" title="Model used">${metaLine}</span>
        <button class="icon-btn" data-act="reanalyze" title="Re-analyze">↻</button>
        <button class="icon-btn" data-act="settings" title="Settings">⚙</button>
      </div>
    </div>
    <div class="body">`;

    // 1. Verdict banner: the takeaway before anything else
    html += `<div class="verdict ${v.toLowerCase()}" id="sec-verdict">
      <span class="badge">${esc(v)}</span>
      <div class="headline">${rich(r.verdict.headline || {
        OPTIMAL: 'Optimal time and space for this problem.',
        SUBOPTIMAL: 'Works, but a better complexity exists.',
        INCORRECT: 'This submission does not pass yet.'
      }[v])}</div>
    </div>
    ${r.statusNote ? `<div class="status-note">${rich(r.statusNote)}</div>` : ''}`;

    // 2. Approach
    html += `<div class="section" id="sec-approach">
      <div class="sec-title"><span class="ico">🧭</span><span class="grad">Approach</span></div>
      <div class="row"><span class="k">Your approach:</span>${topicPath(r.approach.current)}</div>
      <div class="row"><span class="k">Optimal:</span>${topicPath(r.approach.suggested, 'good')}</div>
      ${r.approach.keyIdea ? `<div class="row"><span class="k">Key idea:</span><span class="v">${rich(r.approach.keyIdea)}</span></div>` : ''}
    </div>`;

    // 3. Complexity + deductive math drawer
    const hasMath = r.time.steps.length || r.space.steps.length || r.time.explanation || r.space.explanation;
    const mathBlock = (label, c) => (c.steps.length ? `<div class="math-block"><b>${label} deduction</b>${stepsList(c.steps)}</div>`
      : c.explanation ? `<div class="math-block"><b>${label}</b><div>${rich(c.explanation)}</div></div>` : '');
    html += `<div class="section" id="sec-efficiency">
      <div class="sec-head">
        <div class="sec-title"><span class="ico">⚡</span><span class="grad">Complexity</span></div>
        ${hasMath ? toggleButton('math', 'ƒ(n) Explain math', 'Hide math') : ''}
      </div>
      <div class="cx-line">
        <span><span class="k">Time</span> ${bigO(r.time.current)} <span class="muted">(optimal <span class="good">${bigO(r.time.suggested)}</span>)</span></span>
        <span class="sep-bar">|</span>
        <span><span class="k">Space</span> ${bigO(r.space.current)} <span class="muted">(optimal <span class="good">${bigO(r.space.suggested)}</span>)</span></span>
      </div>
      ${hasMath ? `<div class="drawer" id="drawer-math" hidden>${mathBlock('Time', r.time)}${mathBlock('Space', r.space)}</div>` : ''}
      ${r.efficiencySuggestions ? `<div class="row"><span class="k">Suggestions:</span><span class="v">${rich(r.efficiencySuggestions)}</span></div>` : ''}
      <div class="charts">
        ${complexityCard('Time', r.time, r.percentiles.runtime, r.percentiles.runtimeText, 't')}
        ${complexityCard('Space', r.space, r.percentiles.memory, r.percentiles.memoryText, 's')}
      </div>
    </div>`;

    // 4. Language-level tuning: only when Big-O is optimal but the percentile lags (or TLE)
    if (showLang) {
      const why = r.lang.lagging
        ? `Your algorithm matches the optimal complexity, but it ${[
            timeOpt && r.percentiles.runtime != null && r.percentiles.runtime < 50 ? `beats only <b>${Number(r.percentiles.runtime).toFixed(1)}%</b> on runtime` : '',
            spaceOpt && r.percentiles.memory != null && r.percentiles.memory < 50 ? `<b>${Number(r.percentiles.memory).toFixed(1)}%</b> on memory` : ''
          ].filter(Boolean).join(' and ')}. The gap is constant-factor / language overhead, not Big-O.`
        : '';
      html += `<div class="section" id="sec-language">
        <div class="sec-title"><span class="ico">🛠️</span><span class="grad">Language-Level Optimization</span></div>
        <div class="lang-box">
          ${why ? `<div>${why}</div>` : ''}
          ${r.lang.diagnosis ? `<div>${rich(r.lang.diagnosis)}</div>` : ''}
          ${r.lang.tips.map(t => `<div class="tip">
            <div class="tip-title">${rich(t.title || '')}</div>
            ${t.detail ? `<div>${rich(t.detail)}</div>` : ''}
            ${(t.before || t.after) ? `<div class="ba">
              ${t.before ? `<div><div class="lbl">Before</div>${codeBlock(t.before, true)}</div>` : ''}
              ${t.after ? `<div><div class="lbl">After</div>${codeBlock(t.after, true)}</div>` : ''}
            </div>` : ''}
          </div>`).join('')}
          ${!r.lang.tips.length ? '<div class="meta">The model gave no specific tips. Try Re-analyze or a stronger model.</div>' : ''}
          <div class="meta">Note: LeetCode runtimes are noisy. Re-submitting the same code can move the percentile by a lot.</div>
        </div>
      </div>`;
    }

    // 5. Code review + clean implementation
    html += `<div class="section" id="sec-code">
      <div class="sec-title"><span class="ico">💻</span><span class="grad">${r.improved.provided ? 'Clean implementation' : 'Code review'}</span>${r.improved.provided && r.improved.language ? `<span class="meta">· ${esc(r.improved.language)}</span>` : ''}</div>
      ${(r.style.readability || r.style.structure) ? `<div class="row">
        ${r.style.readability ? `<span class="k">Readability:</span><span class="v ${styleKind(r.style.readability)}">${esc(r.style.readability)}</span>` : ''}
        ${r.style.structure ? `<span class="k" style="margin-left:10px">Structure:</span><span class="v ${styleKind(r.style.structure)}">${esc(r.style.structure)}</span>` : ''}
      </div>` : ''}
      ${r.style.suggestions ? `<div class="row"><span class="v">${rich(r.style.suggestions)}</span></div>` : ''}
      ${r.improved.provided ? `
        ${codeBlock(r.improved.code)}
        ${r.improved.changes.length ? `<ul class="changes">${r.improved.changes.map(c => `<li>${rich(c)}</li>`).join('')}</ul>` : ''}`
        : '<div class="meta">Your code is already clean and idiomatic; no rewrite needed.</div>'}
    </div>`;

    // 6. Interview follow-up + hint drawer
    if (r.followUp.question) {
      html += `<div class="section follow-up" id="sec-followup">
        <div class="sec-head">
          <div class="sec-title"><span class="ico">🎯</span><span class="grad">Interview follow-up</span></div>
          ${r.followUp.hint ? toggleButton('hint', 'Show hint', 'Hide hint') : ''}
        </div>
        <div class="fu-question">${rich(r.followUp.question)}</div>
        ${r.followUp.hint ? `<div class="drawer hint" id="drawer-hint" hidden>💡 <b>Hint:</b> ${rich(r.followUp.hint)}</div>` : ''}
      </div>`;
    }

    html += usageSection(meta);
    html += `</div>`;
    return html;
  }

  /** The small sparkle used by the button, the tab and empty states. */
  const sparkle = (size, gid) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgb(175,82,222)"/><stop offset="1" stop-color="rgb(0,122,255)"/></linearGradient></defs><path fill="url(#${gid})" d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm6.5 11l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6zM6 15l.7 2 2 .7-2 .7L6 20.4l-.7-2-2-.7 2-.7L6 15z"/></svg>`;

  /** Shared click handling inside a rendered panel: copy buttons, section chips, drawers. */
  function handleCommonClick(e, root) {
    const t = e.target.closest('[data-goto],[data-copy],[data-toggle]');
    if (!t) return false;
    e.preventDefault();
    if (t.hasAttribute('data-copy')) {
      const pre = t.parentElement.querySelector('pre');
      navigator.clipboard.writeText(pre.textContent).then(() => { t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy'; }, 1200); });
    } else if (t.dataset.toggle) {
      const drawer = root.getElementById('drawer-' + t.dataset.toggle);
      if (drawer) {
        drawer.hidden = !drawer.hidden;
        t.textContent = drawer.hidden ? t.dataset.closed : t.dataset.open;
        t.setAttribute('aria-expanded', String(!drawer.hidden));
      }
    } else {
      root.getElementById('sec-' + t.dataset.goto)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return true;
  }

  globalThis.LCARender = { esc, rich, bigO, sparkle, codeBlock, normalizeResult, upgrade, renderResult, handleCommonClick };
})();
