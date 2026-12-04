/* Styles injected into the analyzer's shadow root (isolated from LeetCode's CSS). */
globalThis.LCA_STYLES = `
:host {
  all: initial;
  display: block;
  --lca-fg: #262626;
  --lca-muted: #8a8a8e;
  --lca-border: rgba(0,0,0,.08);
  --lca-bg: #ffffff;
  --lca-soft: rgba(0,0,0,.035);
  --lca-code-bg: #f7f7f8;
  --lca-code-fg: #262626;
  --lca-green: #1aa34a;
  --lca-amber: #c27c0e;
  --lca-red: #e5484d;
  --lca-grad: linear-gradient(114deg, rgb(175,82,222) 8%, rgb(0,122,255) 150.58%);
  --lca-grad-soft: linear-gradient(114deg, rgba(175,82,222,.06) 8%, rgba(0,122,255,.06) 150.58%);
  --lca-curve-bg: rgba(0,0,0,.12);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
  color: var(--lca-fg);
  font-size: 12px;
  line-height: 1.5;
}
:host([data-theme="dark"]) {
  --lca-fg: #eff1f6bf;
  --lca-muted: #9da3ae;
  --lca-border: rgba(255,255,255,.1);
  --lca-bg: #262626;
  --lca-soft: rgba(255,255,255,.05);
  --lca-code-bg: #1e1e1e;
  --lca-code-fg: #d4d4d4;
  --lca-green: #2cbb5d;
  --lca-amber: #ffb800;
  --lca-red: #ef4743;
  --lca-grad-soft: linear-gradient(114deg, rgba(175,82,222,.12) 8%, rgba(0,122,255,.12) 150.58%);
  --lca-curve-bg: rgba(255,255,255,.16);
}
* { box-sizing: border-box; }
.panel {
  border-radius: 8px;
  padding: 10px 16px 14px;
  background: var(--lca-grad-soft);
  display: flex; flex-direction: column; gap: 8px;
}
.grad { background-image: var(--lca-grad); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; color: transparent; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; flex-wrap: wrap; }
.chips { display: flex; gap: 10px; flex-wrap: wrap; }
.chip { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; font-size: 12px; background: none; border: 0; padding: 0; font-family: inherit; }
.chip .dot { width: 14px; height: 14px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 9px; color: #fff; -webkit-text-fill-color: #fff; }
.dot.ok { background: var(--lca-green); }
.dot.warn { background: var(--lca-amber); }
.dot.bad { background: var(--lca-red); }
.dot.info { background: rgb(0,122,255); }
.actions { display: flex; gap: 2px; align-items: center; }
.icon-btn { border: 0; background: none; color: var(--lca-muted); cursor: pointer; border-radius: 999px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; }
.icon-btn:hover { background: var(--lca-soft); color: var(--lca-fg); }
.meta { color: var(--lca-muted); font-size: 11px; }
.summary { font-size: 13px; }
hr { border: 0; border-top: 1px solid var(--lca-border); margin: 4px 0; width: 100%; }
.section { display: flex; flex-direction: column; gap: 5px; padding-top: 4px; scroll-margin-top: 12px; }
.section + .section { border-top: 1px dashed var(--lca-border); padding-top: 10px; margin-top: 4px; }
.sec-title { display: flex; align-items: center; gap: 5px; font-size: 14px; margin-bottom: 2px; }
.sec-title .ico { font-size: 13px; -webkit-text-fill-color: initial; }
.row { display: flex; gap: 6px; align-items: flex-start; }
.row > .k { flex-shrink: 0; white-space: nowrap; color: var(--lca-muted); }
.row > .v { color: var(--lca-fg); min-width: 0; }
.path { display: inline-flex; flex-wrap: wrap; gap: 2px 4px; }
.path .sep { margin: 0 2px; }
.good { color: var(--lca-green) !important; }
.warn-t { color: var(--lca-amber) !important; }
.bigo { font-family: KaTeX_Main, "Times New Roman", Times, serif; font-size: 14px; font-style: normal; letter-spacing: .2px; }
.bigo i { font-style: italic; }
code.inl { font-family: Menlo, Monaco, Consolas, "Courier New", monospace; font-size: 11.5px; background: var(--lca-soft); padding: 0 4px; border-radius: 4px; }
.charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 6px; }
@media (max-width: 520px) { .charts { grid-template-columns: 1fr; } }
.chart-card { background: var(--lca-bg); border: 1px solid var(--lca-border); border-radius: 8px; padding: 8px 10px 6px; display: flex; flex-direction: column; gap: 4px; }
.chart-head { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.chart-head .name { color: var(--lca-muted); font-size: 11px; text-transform: uppercase; letter-spacing: .6px; }
.chart-body { display: flex; justify-content: center; }
.lca-chart { width: 100%; max-width: 220px; height: auto; display: block; overflow: visible; }
.lca-axis { fill: none; stroke: var(--lca-muted); stroke-width: 1; opacity: .7; }
.lca-axis-label { fill: var(--lca-muted); font-size: 8px; font-style: italic; }
.lca-curve-bg { fill: none; stroke: var(--lca-curve-bg); stroke-width: 1.1; }
.lca-curve-current { fill: none; stroke: var(--lca-fg); stroke-width: 2.2; stroke-linecap: round; }
.lca-curve-current.lca-optimal { stroke: var(--lca-green); }
.lca-curve-suggested { fill: none; stroke: var(--lca-green); stroke-width: 2; stroke-dasharray: 4 3; stroke-linecap: round; }
.legend { display: flex; gap: 10px; color: var(--lca-muted); font-size: 10.5px; justify-content: center; }
.legend span::before { content: ""; display: inline-block; width: 14px; height: 0; border-top: 2px solid var(--lca-fg); vertical-align: middle; margin-right: 4px; }
.legend span.opt::before { border-top: 2px dashed var(--lca-green); }
.legend span.same::before { border-top-color: var(--lca-green); }
.explain { color: var(--lca-muted); font-size: 11.5px; }
.badge { display: inline-block; padding: 0 6px; border-radius: 999px; font-size: 11px; border: 1px solid currentColor; line-height: 16px; }
.lang-box { border-radius: 8px; border: 1px solid color-mix(in srgb, var(--lca-amber) 45%, transparent); background: color-mix(in srgb, var(--lca-amber) 7%, transparent); padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; }
.tip { display: flex; flex-direction: column; gap: 4px; }
.tip-title { font-weight: 600; font-size: 12.5px; }
.ba { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
@media (max-width: 520px) { .ba { grid-template-columns: 1fr; } }
.ba .lbl { font-size: 10px; color: var(--lca-muted); text-transform: uppercase; letter-spacing: .5px; margin-bottom: 2px; }
.code-wrap { position: relative; }
pre { margin: 0; background: var(--lca-code-bg); color: var(--lca-code-fg); border-radius: 8px; padding: 10px 12px; overflow: auto; font-family: Menlo, Monaco, Consolas, "Andale Mono", "Ubuntu Mono", "Courier New", monospace; font-size: 12.5px; line-height: 1.5; tab-size: 4; white-space: pre; max-height: 420px; }
pre.small { font-size: 11.5px; padding: 6px 8px; max-height: 180px; }
.copy { position: absolute; top: 6px; right: 6px; font-size: 11px; border: 1px solid var(--lca-border); background: var(--lca-bg); color: var(--lca-fg); border-radius: 6px; padding: 2px 8px; cursor: pointer; opacity: .85; }
.copy:hover { opacity: 1; }
ul.changes { margin: 0; padding-left: 18px; }
ul.changes li { margin: 1px 0; }
.status-note { border-left: 3px solid var(--lca-red); padding: 4px 8px; background: color-mix(in srgb, var(--lca-red) 7%, transparent); border-radius: 4px; }
.loading { display: flex; flex-direction: column; gap: 8px; padding: 6px 0; }
.shimmer { height: 10px; border-radius: 6px; background: linear-gradient(90deg, var(--lca-soft) 25%, rgba(127,127,255,.18) 50%, var(--lca-soft) 75%); background-size: 200% 100%; animation: sh 1.3s infinite linear; }
@keyframes sh { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.error { color: var(--lca-red); white-space: pre-wrap; word-break: break-word; }
.btn { font-family: inherit; font-size: 12px; border-radius: 6px; padding: 4px 10px; cursor: pointer; border: 1px solid var(--lca-border); background: var(--lca-bg); color: var(--lca-fg); }
.btn.primary { border: 0; color: #fff; background: var(--lca-grad); }
.btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
details summary { cursor: pointer; color: var(--lca-muted); }
.empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; padding: 28px 12px 20px; font-size: 13px; }
.empty-ico { width: 56px; height: 56px; border-radius: 16px; display: flex; align-items: center; justify-content: center; background: var(--lca-soft); }
.empty .btn.primary { padding: 7px 16px; font-size: 13px; }
/* review card: verdict banner, drawers, follow-up */
.verdict { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 8px; border: 1px solid; margin: 2px 0 4px; }
.verdict .badge { flex-shrink: 0; font-size: 11px; font-weight: 700; letter-spacing: .6px; padding: 2px 8px; border-radius: 999px; color: #fff; -webkit-text-fill-color: #fff; border: 0; line-height: 18px; }
.verdict .headline { font-size: 13px; font-weight: 500; }
.verdict.optimal { border-color: color-mix(in srgb, var(--lca-green) 45%, transparent); background: color-mix(in srgb, var(--lca-green) 8%, transparent); }
.verdict.optimal .badge { background: var(--lca-green); }
.verdict.suboptimal { border-color: color-mix(in srgb, var(--lca-amber) 45%, transparent); background: color-mix(in srgb, var(--lca-amber) 8%, transparent); }
.verdict.suboptimal .badge { background: var(--lca-amber); }
.verdict.incorrect { border-color: color-mix(in srgb, var(--lca-red) 45%, transparent); background: color-mix(in srgb, var(--lca-red) 8%, transparent); }
.verdict.incorrect .badge { background: var(--lca-red); }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ghost-btn { font-family: inherit; font-size: 11.5px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--lca-border); background: var(--lca-bg); color: var(--lca-fg); cursor: pointer; white-space: nowrap; }
.ghost-btn:hover { border-color: rgba(127,127,255,.6); }
.drawer { border: 1px dashed var(--lca-border); border-radius: 8px; padding: 8px 10px; background: var(--lca-soft); display: flex; flex-direction: column; gap: 8px; }
.drawer[hidden] { display: none; }
.math-block b { font-size: 12px; }
ol.steps { margin: 4px 0 0; padding-left: 20px; }
ol.steps li { margin: 2px 0; }
.cx-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.cx-line .k { color: var(--lca-muted); margin-right: 2px; }
.cx-line .sep-bar { color: var(--lca-border); }
.muted { color: var(--lca-muted); }
.follow-up .fu-question { font-size: 12.5px; }
.drawer.hint { border-style: solid; border-color: color-mix(in srgb, var(--lca-amber) 40%, transparent); background: color-mix(in srgb, var(--lca-amber) 6%, transparent); display: block; }
.drawer.hint[hidden] { display: none; }
.usage-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.stat { background: var(--lca-bg); border: 1px solid var(--lca-border); border-radius: 8px; padding: 6px 10px; }
.stat .n { font-size: 16px; font-weight: 600; }
.stat .l { color: var(--lca-muted); font-size: 11px; }
a { color: rgb(0,122,255); text-decoration: none; }
a:hover { text-decoration: underline; }
`;
