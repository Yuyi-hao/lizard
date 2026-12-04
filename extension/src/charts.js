/* Complexity growth-curve charts (pure SVG, no dependencies). */
(() => {
  'use strict';

  const CLASSES = ['1', 'logn', 'sqrtn', 'n', 'nlogn', 'n2', 'n2logn', 'n3', '2n', 'n!'];

  const LABELS = {
    '1': 'O(1)', logn: 'O(log n)', sqrtn: 'O(√n)', n: 'O(n)', nlogn: 'O(n log n)',
    n2: 'O(n²)', n2logn: 'O(n² log n)', n3: 'O(n³)', '2n': 'O(2ⁿ)', 'n!': 'O(n!)'
  };

  const log2 = x => Math.log2(Math.max(x, 0) + 1);
  // y = f(n) for n in [0, 10]; plot clips at y = 10.
  const FN = {
    '1': () => 1,
    logn: n => log2(n) * 0.9,
    sqrtn: n => Math.sqrt(n) * 1.5,
    n: n => n,
    nlogn: n => n * log2(n) / 2.2,
    n2: n => (n * n) / 2.5,
    n2logn: n => (n * n * log2(n)) / 5,
    n3: n => (n * n * n) / 8,
    '2n': n => Math.pow(2, n) - 1,
    'n!': n => gamma(n + 1) - 1
  };

  function gamma(z) { // Lanczos approximation, fine for small positive z
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61560821366497, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    let x = c[0];
    for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
    const t = z + g + 0.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }

  /** Best-effort mapping of a free-form Big-O string to a chart class. */
  function classFromBigO(str) {
    if (!str) return null;
    let s = String(str).toLowerCase()
      .replace(/\s+/g, '')
      .replace(/^o\(/, '').replace(/\)$/, '')
      .replace(/\\log/g, 'log').replace(/\\cdot|\\times|·|×/g, '*')
      .replace(/[{}\\]/g, '');
    if (!s) return null;
    if (s.includes('!')) return 'n!';
    s = s.replace(/√/g, 'sqrt')
      .replace(/\b(?:max|min)\(([^,()]*),[^()]*\)/g, '$1')  // O(max(n,m)) -> n: one dominant variable
      .replace(/log(?:\^\d+|²)?/g, 'log');                     // log^2 n counts as log n
    if (/\d\^[a-z]|[a-z]\^[a-z]/.test(s)) return '2n';
    s = s.replace(/²/g, '^2').replace(/³/g, '^3');

    // Score every additive term and keep the dominant one.
    let best = { deg: 0, log: false, sqrt: false };
    for (const term of s.split('+')) {
      const log = /log/.test(term);
      let t = term.replace(/log\w*?\([^)]*\)|log[a-z]?/g, '');
      const sqrt = /sqrt/.test(t);
      t = t.replace(/sqrt\(?[a-z]\)?/g, '');
      let deg = 0;
      t = t.replace(/[a-z]\^(\d)/g, (_, d) => { deg += Number(d); return ''; });
      deg += (t.match(/[a-z]/g) || []).length;
      const score = deg + (sqrt ? 0.5 : 0) + (log ? 0.1 : 0);
      const bestScore = best.deg + (best.sqrt ? 0.5 : 0) + (best.log ? 0.1 : 0);
      if (score > bestScore) best = { deg, log, sqrt };
    }
    if (best.deg >= 3) return 'n3';
    if (best.deg === 2) return best.log ? 'n2logn' : 'n2';
    if (best.deg === 1) return best.log || best.sqrt ? 'nlogn' : 'n';
    if (best.sqrt) return 'sqrtn';
    if (best.log) return 'logn';
    return '1';
  }

  function normalizeClass(cls, bigO) {
    const c = String(cls || '').toLowerCase().replace(/[\s^()*·]/g, '').replace(/^o/, '');
    const alias = { 1: '1', const: '1', constant: '1', logn: 'logn', log: 'logn', sqrtn: 'sqrtn', 'n': 'n',
      nlogn: 'nlogn', n2: 'n2', 'n²': 'n2', n2logn: 'n2logn', n3: 'n3', 'n³': 'n3', '2n': '2n', exp: '2n',
      exponential: '2n', 'n!': 'n!', factorial: 'n!' };
    if (alias[c]) return alias[c];
    if (CLASSES.includes(c)) return c;
    return classFromBigO(bigO) || 'n';
  }

  function path(fn, x0, y0, w, h) {
    const pts = [];
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const n = (i / steps) * 10;
      const y = fn(n);
      if (!Number.isFinite(y)) break;
      const yc = Math.min(y, 10.5);
      pts.push(`${(x0 + (n / 10) * w).toFixed(1)},${(y0 - (yc / 10) * h).toFixed(1)}`);
      if (y > 10.5) break;
    }
    return 'M' + pts.join(' L');
  }

  /**
   * Render a chart as an SVG string.
   * opts: { current, suggested } chart classes.
   */
  function renderChart({ current, suggested, id }) {
    const W = 168, H = 132, x0 = 6, y0 = H - 6, w = W - 12, h = H - 14;
    const clip = `lca-clip-${id || Math.random().toString(36).slice(2)}`;
    const others = CLASSES.filter(c => c !== current && c !== suggested);
    const sameClass = current === suggested;
    let svg = `<svg class="lca-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${LABELS[current] || ''} growth chart">`;
    svg += `<defs><clipPath id="${clip}"><rect x="${x0}" y="${y0 - h}" width="${w}" height="${h}"/></clipPath></defs>`;
    svg += `<g clip-path="url(#${clip})">`;
    for (const c of others) {
      svg += `<path d="${path(FN[c], x0, y0, w, h)}" class="lca-curve-bg"><title>${LABELS[c]}</title></path>`;
    }
    if (!sameClass && suggested && FN[suggested]) {
      svg += `<path d="${path(FN[suggested], x0, y0, w, h)}" class="lca-curve-suggested"><title>Optimal: ${LABELS[suggested]}</title></path>`;
    }
    if (current && FN[current]) {
      svg += `<path d="${path(FN[current], x0, y0, w, h)}" class="lca-curve-current${sameClass ? ' lca-optimal' : ''}"><title>Yours: ${LABELS[current]}</title></path>`;
    }
    svg += `</g>`;
    svg += `<path d="M${x0},${y0 - h} L${x0},${y0} L${x0 + w},${y0}" class="lca-axis"/>`;
    svg += `<text x="${x0 + w}" y="${y0 - 2}" class="lca-axis-label" text-anchor="end">n</text>`;
    svg += `</svg>`;
    return svg;
  }

  globalThis.LCACharts = { CLASSES, LABELS, classFromBigO, normalizeClass, renderChart };
})();
