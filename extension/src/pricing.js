/* Token pricing and usage-log helpers, shared by the background worker
 * (via importScripts) and the settings page (via <script>).
 * Prices are USD per 1M tokens.
 */
(() => {
  'use strict';

  const USAGE_KEY = 'lca:usage';
  const USAGE_MAX = 5000;

  // Built-in list prices. Only providers whose prices are stable and known are
  // listed; for anything else the user enters a price in settings.
  const DEFAULT_PRICES = {
    'claude-fable-5-2': { in: 8, out: 40 },
    'claude-opus-5-5': { in: 4, out: 20 },
    'claude-opus-5': { in: 5, out: 25 },
    'claude-sonnet-5-5': { in: 2, out: 10 },
    'claude-sonnet-5': { in: 2, out: 10 },
    'claude-haiku-5-5': { in: 0.10, out: 0.50 }
  };

  const isLocalUrl = url => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/.test(url || '');

  const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

  /** { in, out, source: 'custom' | 'default' } or null when unknown. */
  function priceFor(settings, model) {
    const custom = settings?.prices?.[model];
    if (custom && (num(custom.in) != null || num(custom.out) != null)) {
      return { in: num(custom.in) || 0, out: num(custom.out) || 0, source: 'custom' };
    }
    const d = DEFAULT_PRICES[model];
    return d ? { ...d, source: 'default' } : null;
  }

  /**
   * usage: { input, output, cost? } -> { cost, costSource }
   * costSource: 'provider' (reported by API), 'estimate' (tokens × price),
   *             'local' (free), or null (unknown / free tier).
   */
  function computeCost(settings, model, usage) {
    if (usage?.cost != null && Number.isFinite(Number(usage.cost))) {
      return { cost: Number(usage.cost), costSource: 'provider' };
    }
    if (isLocalUrl(settings?.baseUrl)) return { cost: 0, costSource: 'local' };
    const p = priceFor(settings, model);
    if (!p || usage?.input == null) return { cost: null, costSource: null };
    return {
      cost: ((usage.input || 0) * p.in + (usage.output || 0) * p.out) / 1e6,
      costSource: 'estimate'
    };
  }

  function formatCost(cost) {
    if (cost == null) return '';
    if (cost === 0) return '$0';
    if (cost < 0.0001) return '<$0.0001';
    if (cost < 0.01) return '$' + cost.toFixed(4);
    return '$' + cost.toFixed(cost < 1 ? 3 : 2);
  }

  function formatTokens(n) {
    if (n == null) return '–';
    return n >= 10000 ? (n / 1000).toFixed(1) + 'k' : n.toLocaleString('en-US');
  }

  /** Sum a list of usage entries. */
  function summarize(entries) {
    const s = { count: 0, input: 0, output: 0, cost: 0, costKnown: 0 };
    for (const e of entries) {
      s.count++;
      s.input += e.input || 0;
      s.output += e.output || 0;
      if (e.cost != null) { s.cost += e.cost; s.costKnown++; }
    }
    return s;
  }

  const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

  globalThis.LCA_PRICING = {
    USAGE_KEY, USAGE_MAX, DEFAULT_PRICES,
    isLocalUrl, priceFor, computeCost, formatCost, formatTokens, summarize, startOfToday
  };
})();
