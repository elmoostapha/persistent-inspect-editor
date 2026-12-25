/* Persistent Inspect Editor — UI primitives for the in-page editor (rendered in a closed Shadow DOM). */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.ui) return;

  const P = {
    logo: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    cursor: '<path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/><path d="M13 13l6 6"/>',
    type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    move: '<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
    parent: '<polyline points="14 9 9 4 4 9"/><path d="M20 20h-7a4 4 0 0 1-4-4V4"/>',
    up: '<polyline points="18 15 12 9 6 15"/>',
    down: '<polyline points="6 9 12 15 18 9"/>',
    right: '<polyline points="9 18 15 12 9 6"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    reset: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    locate: '<circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/>',
    history: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
    underline: '<path d="M6 3v7a6 6 0 0 0 6 6 6 6 0 0 0 6-6V3"/><line x1="4" y1="21" x2="20" y2="21"/>',
    keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    dock: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    replace: '<path d="M14 4h6v6"/><path d="M20 4l-7 7"/><path d="M10 20H4v-6"/><path d="M4 20l7-7"/>'
  };

  function icon(name, size) {
    const s = size || 16;
    return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || '') + '</svg>';
  }

  /** Tiny hyperscript helper. h('div.cls#id', {attrs/on*}, children) */
  function h(spec, props, children) {
    const m = String(spec).match(/^([a-z0-9-]+)?((?:[.#][^.#]+)*)$/i);
    const el = document.createElement((m && m[1]) || 'div');
    if (m && m[2]) {
      m[2].replace(/([.#])([^.#]+)/g, (_, t, v) => { if (t === '.') el.classList.add(v); else el.id = v; return ''; });
    }
    if (props && (typeof props !== 'object' || Array.isArray(props) || props instanceof Node)) { children = props; props = null; }
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'html') el.innerHTML = PE.util.toTrusted(v);
        else if (k === 'text') el.textContent = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'keydown') el.__peKeydown = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    if (children == null || children === false) return;
    if (!Array.isArray(children)) children = [children];
    for (const c of children) {
      if (c == null || c === false) continue;
      if (Array.isArray(c)) append(el, c);
      else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }

  const CSS = `
:host { all: initial !important; }
* { box-sizing: border-box; }
.pe { --accent:#7c5cff; --accent-2:#5b8cff; --accent-soft:rgba(124,92,255,.16); --danger:#ff5d6c; --ok:#2fd48f; --warn:#ffb547;
  --bg:#16171d; --bg-2:#1d1f27; --bg-3:#262935; --bg-4:#30344a; --fg:#eceef6; --fg-2:#a9aec3; --fg-3:#737995; --line:rgba(255,255,255,.08);
  --shadow:0 18px 50px rgba(0,0,0,.45), 0 2px 8px rgba(0,0,0,.3); --radius:12px;
  font: 12.5px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--fg); -webkit-font-smoothing: antialiased; letter-spacing: 0; text-align: left; }
.pe.light { --bg:#ffffff; --bg-2:#f6f7fb; --bg-3:#eceef5; --bg-4:#dfe2ee; --fg:#161827; --fg-2:#4d5370; --fg-3:#8a90a8; --line:rgba(20,22,40,.09);
  --accent-soft:rgba(124,92,255,.12); --shadow:0 18px 50px rgba(30,30,60,.18), 0 2px 8px rgba(30,30,60,.08); }
.ic { display:block; flex:none; }
button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; }
input, select, textarea { font: inherit; color: var(--fg); }
.mono { font-family: "JetBrains Mono", "SFMono-Regular", Menlo, Consolas, monospace; font-size: 11.5px; }

/* Overlays */
.ov { position: fixed; pointer-events: none; z-index: 1; border-radius: 2px; display:none; }
.ov.hover { outline: 2px solid var(--accent-2); background: rgba(91,140,255,.10); transition: all .06s linear; }
.ov.sel { outline: 2px solid var(--accent); background: rgba(124,92,255,.07); }
.ov.sel.moving { outline-style: dashed; cursor: move; }
.ov-m { position: fixed; pointer-events:none; display:none; background: rgba(255,170,70,.18); z-index:0; }
.ov-p { position: fixed; pointer-events:none; display:none; background: rgba(60,210,140,.18); z-index:0; }
.tag { position: fixed; pointer-events: none; z-index: 3; display:none; padding: 3px 7px; border-radius: 6px; background: var(--accent); color: #fff;
  font: 600 11px/1.3 "JetBrains Mono", Menlo, Consolas, monospace; white-space: nowrap; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0,0,0,.3); }
.tag.hover { background: var(--accent-2); }
.tag .dim { opacity: .75; font-weight: 400; margin-left: 6px; }
.drag-handle { position: fixed; pointer-events: auto; z-index: 5; display:none; align-items:center; gap: 4px; padding: 3px 8px; border-radius: 6px;
  background: var(--accent); color: #fff; font: 600 11px/1.3 Inter, system-ui, sans-serif; cursor: grab; user-select: none;
  box-shadow: 0 4px 14px rgba(0,0,0,.32); transition: filter .12s, transform .1s; }
.drag-handle:hover { filter: brightness(1.12); }
.drag-handle:active, .drag-handle.dragging { cursor: grabbing; background: var(--accent-2); }
.drag-coords { position: fixed; pointer-events: none; z-index: 20; display:none; padding: 4px 9px; border-radius: 7px;
  background: #11131b; color: #fff; border: 1px solid rgba(255,255,255,.15);
  font: 600 11px/1.3 "JetBrains Mono", Menlo, Consolas, monospace; box-shadow: 0 8px 20px rgba(0,0,0,.4); }

/* Toolbar */
.toolbar { position: fixed; z-index: 10; display: flex; align-items: center; gap: 2px; padding: 5px; background: var(--bg); border: 1px solid var(--line);
  border-radius: 14px; box-shadow: var(--shadow); user-select: none; animation: pop .18s ease-out; }
@keyframes pop { from { opacity: 0; transform: translateY(6px) scale(.98); } to { opacity: 1; transform: none; } }
.toolbar .grip { color: var(--fg-3); cursor: grab; padding: 6px 2px; }
.toolbar .grip:active { cursor: grabbing; }
.toolbar .brand { width: 26px; height: 26px; border-radius: 8px; background: linear-gradient(135deg, var(--accent), var(--accent-2)); color:#fff; display:grid; place-items:center; margin-right: 4px; }
.tb { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 32px; min-width: 32px; padding: 0 8px; border-radius: 9px; color: var(--fg-2); transition: background .12s, color .12s; }
.tb:hover { background: var(--bg-3); color: var(--fg); }
.tb.on { background: var(--accent-soft); color: var(--accent); }
.tb.danger:hover { background: rgba(255,93,108,.14); color: var(--danger); }
.tb:disabled { opacity: .35; pointer-events: none; }
.tb .lbl { font-weight: 500; font-size: 12px; }
.sep { width: 1px; height: 20px; background: var(--line); margin: 0 4px; }
.status { display:flex; align-items:center; gap:6px; padding: 0 8px; color: var(--fg-3); font-size: 11.5px; white-space: nowrap; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px rgba(47,212,143,.18); }
.status.saving .dot { background: var(--warn); box-shadow: 0 0 0 3px rgba(255,181,71,.2); animation: pulse 1s infinite; }
.status.error .dot { background: var(--danger); box-shadow: 0 0 0 3px rgba(255,93,108,.2); }
.status.error { color: var(--danger); }
@keyframes pulse { 50% { opacity: .4; } }
[data-tip]:hover::after { content: attr(data-tip); position: absolute; top: calc(100% + 8px); left: 50%; transform: translateX(-50%); background: #0b0c10; color: #fff;
  padding: 5px 8px; border-radius: 6px; font-size: 11px; font-weight: 500; white-space: nowrap; pointer-events: none; z-index: 30; box-shadow: 0 6px 18px rgba(0,0,0,.3); }
.toolbar.flip [data-tip]:hover::after { top: auto; bottom: calc(100% + 8px); }

/* Panel */
.panel { position: fixed; z-index: 9; top: 12px; right: 12px; bottom: 12px; width: 360px; display: flex; flex-direction: column; background: var(--bg);
  border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); overflow: hidden; animation: slide .2s ease-out; }
.panel.left { right: auto; left: 12px; }
@keyframes slide { from { opacity: 0; transform: translateX(16px); } to { opacity: 1; transform: none; } }
.ph { display:flex; align-items:center; gap: 8px; padding: 12px 12px 0 14px; }
.ph .title { font-weight: 650; font-size: 13px; flex: 1; display:flex; align-items:center; gap:8px; }
.ph .title .brand { width: 22px; height: 22px; border-radius: 7px; background: linear-gradient(135deg, var(--accent), var(--accent-2)); color:#fff; display:grid; place-items:center; }
.iconbtn { width: 28px; height: 28px; display:grid; place-items:center; border-radius: 8px; color: var(--fg-2); position: relative; flex: none; }
.iconbtn:hover { background: var(--bg-3); color: var(--fg); }
.iconbtn.danger:hover { color: var(--danger); background: rgba(255,93,108,.12); }
.iconbtn.on { color: var(--accent); background: var(--accent-soft); }
.tabs { display: flex; gap: 2px; padding: 10px 10px 0; border-bottom: 1px solid var(--line); }
.tab { padding: 8px 10px 9px; color: var(--fg-3); font-weight: 600; font-size: 12px; border-bottom: 2px solid transparent; margin-bottom: -1px; display:flex; gap:6px; align-items:center; }
.tab:hover { color: var(--fg); }
.tab.on { color: var(--fg); border-bottom-color: var(--accent); }
.tab .badge { background: var(--bg-3); color: var(--fg-2); border-radius: 10px; padding: 0 6px; font-size: 10.5px; }
.tab .badge.err { background: rgba(255,93,108,.18); color: var(--danger); }
.pb { flex: 1; overflow: auto; padding: 12px 14px 18px; scrollbar-width: thin; scrollbar-color: var(--bg-4) transparent; }
.pb::-webkit-scrollbar { width: 8px; } .pb::-webkit-scrollbar-thumb { background: var(--bg-4); border-radius: 8px; }

.elhead { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 10px 8px; margin-bottom: 10px; }
.elhead .row1 { display:flex; align-items:center; gap: 8px; }
.eltag { font: 600 12.5px/1.3 "JetBrains Mono", Menlo, Consolas, monospace; color: var(--accent); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.elsel { margin-top: 4px; color: var(--fg-3); word-break: break-all; font-size: 11px; cursor: copy; }
.elsel:hover { color: var(--fg-2); }
.qa { display:flex; gap: 2px; margin-top: 8px; flex-wrap: wrap; }
.chips { display:flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 12px; }
.chip { padding: 5px 9px; border-radius: 8px; background: var(--bg-2); color: var(--fg-2); font-weight: 550; font-size: 11.5px; border: 1px solid var(--line); }
.chip:hover { color: var(--fg); background: var(--bg-3); }
.chip.on { background: var(--accent); color: #fff; border-color: transparent; }
.seg { display:inline-flex; background: var(--bg-2); border: 1px solid var(--line); border-radius: 9px; padding: 2px; gap: 2px; }
.seg button { padding: 4px 9px; border-radius: 7px; color: var(--fg-2); font-size: 11.5px; font-weight: 550; display:flex; align-items:center; gap:4px; }
.seg button.on { background: var(--bg-4); color: var(--fg); }
.sec { margin: 6px 0 14px; }
.sech { font-size: 10.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--fg-3); font-weight: 700; margin: 14px 0 8px; display:flex; align-items:center; gap:8px; }
.sech::after { content:''; flex:1; height:1px; background: var(--line); }
.field { display: grid; grid-template-columns: 108px 1fr auto; align-items: center; gap: 8px; margin-bottom: 6px; min-height: 30px; }
.field > label { color: var(--fg-2); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display:flex; align-items:center; gap:5px; }
.field.mod > label { color: var(--fg); }
.field.mod > label::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex:none; }
.field .ctl { display:flex; gap: 6px; align-items: center; min-width: 0; }
.field .clr { width: 22px; height: 22px; display:grid; place-items:center; border-radius: 6px; color: var(--fg-3); visibility: hidden; }
.field.mod .clr { visibility: visible; }
.field .clr:hover { color: var(--danger); background: rgba(255,93,108,.12); }
.inp, .sel, .ta { width: 100%; min-width: 0; height: 30px; padding: 0 9px; background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; outline: none; transition: border-color .12s, box-shadow .12s; }
.inp:focus, .sel:focus, .ta:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.inp::placeholder, .ta::placeholder { color: var(--fg-3); }
.sel { appearance: none; padding-right: 24px; background-image: linear-gradient(45deg, transparent 50%, var(--fg-3) 50%), linear-gradient(135deg, var(--fg-3) 50%, transparent 50%);
  background-position: calc(100% - 13px) 12px, calc(100% - 9px) 12px; background-size: 4px 4px; background-repeat: no-repeat; }
.sel option { background: var(--bg-2); color: var(--fg); }
.ta { height: auto; min-height: 70px; padding: 8px 9px; resize: vertical; line-height: 1.5; }
.ta.code { font-family: "JetBrains Mono", Menlo, Consolas, monospace; font-size: 11.5px; min-height: 120px; white-space: pre; tab-size: 2; }
.swatch { position: relative; width: 30px; height: 30px; flex: none; border-radius: 8px; border: 1px solid var(--line); overflow: hidden;
  background-image: linear-gradient(45deg,#8883 25%,transparent 25%),linear-gradient(-45deg,#8883 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#8883 75%),linear-gradient(-45deg,transparent 75%,#8883 75%);
  background-size: 8px 8px; background-position: 0 0,0 4px,4px -4px,-4px 0; }
.swatch i { position:absolute; inset:0; }
.swatch input { position:absolute; inset:-6px; width: 44px; height: 44px; opacity: 0; cursor: pointer; }
.range { width: 100%; accent-color: var(--accent); }
.rangeval { width: 46px; flex:none; text-align: right; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.btn { display:inline-flex; align-items:center; justify-content:center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 8px; background: var(--bg-3); color: var(--fg); font-weight: 600; font-size: 12px; border: 1px solid var(--line); white-space: nowrap; }
.btn:hover { background: var(--bg-4); }
.btn.primary { background: linear-gradient(135deg, var(--accent), var(--accent-2)); color: #fff; border-color: transparent; }
.btn.primary:hover { filter: brightness(1.08); }
.btn.danger { color: var(--danger); }
.btn.danger:hover { background: rgba(255,93,108,.12); }
.btn.sm { height: 26px; padding: 0 9px; font-size: 11.5px; }
.btn.block { width: 100%; }
.btnrow { display:flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.muted { color: var(--fg-3); }
.hint { color: var(--fg-3); font-size: 11.5px; margin: 4px 0 8px; }
.empty { text-align: center; padding: 34px 14px; color: var(--fg-3); }
.empty .big { width: 54px; height: 54px; border-radius: 16px; margin: 0 auto 12px; display:grid; place-items:center; background: var(--accent-soft); color: var(--accent); }
.empty h4 { margin: 0 0 6px; color: var(--fg); font-size: 14px; }
.kbd { display:inline-block; font: 600 10.5px/1 "JetBrains Mono", Menlo, monospace; padding: 3px 5px; border-radius: 5px; background: var(--bg-3); border: 1px solid var(--line); color: var(--fg-2); }
.switch { position: relative; width: 32px; height: 18px; flex: none; }
.switch input { opacity: 0; width: 0; height: 0; position:absolute; }
.switch span { position: absolute; inset: 0; background: var(--bg-4); border-radius: 18px; transition: .15s; cursor: pointer; }
.switch span::before { content: ''; position: absolute; width: 14px; height: 14px; left: 2px; top: 2px; background: #fff; border-radius: 50%; transition: .15s; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.switch input:checked + span { background: var(--accent); }
.switch input:checked + span::before { transform: translateX(14px); }

/* Box model */
.box { position: relative; border: 1px dashed rgba(255,170,70,.6); background: rgba(255,170,70,.07); border-radius: 10px; padding: 22px 34px; margin: 6px 0 12px; text-align:center; }
.box .lbl { position:absolute; top: 4px; left: 8px; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--fg-3); }
.box.pad { border-color: rgba(60,210,140,.6); background: rgba(60,210,140,.07); margin: 0; }
.box .core { background: var(--accent-soft); border: 1px solid rgba(124,92,255,.35); border-radius: 6px; padding: 8px; color: var(--fg-2); font-size: 11px; }
.bm { position: absolute; width: 44px; height: 20px; text-align: center; background: transparent; border: 1px solid transparent; border-radius: 5px; color: var(--fg); font-size: 11px; outline: none; padding: 0 2px; }
.bm:hover { border-color: var(--line); } .bm:focus { border-color: var(--accent); background: var(--bg); }
.bm.t { top: 2px; left: 50%; transform: translateX(-50%); } .bm.b { bottom: 2px; left: 50%; transform: translateX(-50%); }
.bm.l { left: 2px; top: 50%; transform: translateY(-50%); width: 32px; } .bm.r { right: 2px; top: 50%; transform: translateY(-50%); width: 32px; }
.bm.mod { color: var(--accent); font-weight: 700; }

/* Lists */
.list { display: flex; flex-direction: column; gap: 6px; }
.item { background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 8px 8px 10px; display:flex; align-items:center; gap: 8px; }
.item.off { opacity: .5; }
.item.bad { border-color: rgba(255,93,108,.45); }
.item .main { flex: 1; min-width: 0; }
.item .t1 { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item .t2 { color: var(--fg-3); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item .err { color: var(--danger); font-size: 11px; display:flex; gap: 4px; align-items:center; margin-top: 2px; white-space: normal; }
.item .ticon { width: 26px; height: 26px; border-radius: 7px; background: var(--bg-3); display:grid; place-items:center; color: var(--fg-2); flex:none; }
.group { margin-bottom: 10px; }
.grouph { display:flex; align-items:center; gap: 6px; font: 600 11.5px/1.3 "JetBrains Mono", Menlo, monospace; color: var(--accent); margin: 10px 0 6px; cursor: pointer; overflow:hidden; text-overflow: ellipsis; white-space: nowrap; }
.grouph:hover { text-decoration: underline; }
.banner { display:flex; gap: 8px; align-items:flex-start; padding: 10px; border-radius: 10px; background: rgba(255,181,71,.12); color: var(--warn); border: 1px solid rgba(255,181,71,.3); margin-bottom: 10px; font-size: 12px; }
.banner.err { background: rgba(255,93,108,.12); color: var(--danger); border-color: rgba(255,93,108,.3); }
.banner.info { background: var(--accent-soft); color: var(--fg); border-color: rgba(124,92,255,.3); }

/* DOM tree */
.crumbs { display:flex; flex-wrap: wrap; gap: 2px; margin-bottom: 10px; }
.crumb { font: 500 11px/1.2 "JetBrains Mono", Menlo, monospace; padding: 4px 6px; border-radius: 6px; color: var(--fg-2); background: var(--bg-2); max-width: 150px; overflow:hidden; text-overflow: ellipsis; white-space: nowrap; }
.crumb:hover { color: var(--fg); background: var(--bg-3); }
.crumb.on { color: #fff; background: var(--accent); }
.tree { background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 6px; font: 11.5px/1.6 "JetBrains Mono", Menlo, monospace; max-height: 260px; overflow: auto; }
.node { display:flex; align-items:center; gap: 4px; padding: 1px 6px; border-radius: 5px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--fg-2); }
.node:hover { background: var(--bg-3); }
.node.on { background: var(--accent-soft); color: var(--fg); }
.node.hidden { opacity: .45; }
.node .tg { color: #ff7ab6; } .node .at { color: #ffcb6b; } .node .av { color: #89ddff; } .node .tx { color: var(--fg-3); overflow:hidden; text-overflow: ellipsis; }
.light .node .tg { color: #c2185b; } .light .node .at { color: #b26a00; } .light .node .av { color: #0277bd; }
.src { background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font: 11px/1.55 "JetBrains Mono", Menlo, monospace; max-height: 220px; overflow:auto; white-space: pre-wrap; word-break: break-all; color: var(--fg-2); }
.src .tg { color: #ff7ab6; } .src .at { color: #ffcb6b; } .src .av { color: #89ddff; }
.light .src .tg { color: #c2185b; } .light .src .at { color: #b26a00; } .light .src .av { color: #0277bd; }

.attr { display:grid; grid-template-columns: 110px 1fr auto; gap: 6px; margin-bottom: 6px; align-items:center; }
.attr .name { font: 500 11.5px "JetBrains Mono", Menlo, monospace; color: var(--fg-2); overflow:hidden; text-overflow: ellipsis; white-space: nowrap; }
.cssrule { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px; margin-bottom: 10px; }
.cssrule.off { opacity: .6; }
.cssrule .top { display:flex; align-items:center; gap: 6px; margin-bottom: 8px; }
.cssrule .name { flex:1; background: transparent; border: 1px solid transparent; border-radius: 6px; font-weight: 650; padding: 3px 6px; outline:none; min-width: 0; }
.cssrule .name:focus { border-color: var(--accent); background: var(--bg); }
.cssrule .foot { display:flex; align-items:center; gap: 10px; margin-top: 6px; font-size: 11px; color: var(--fg-3); flex-wrap: wrap; }
.cssrule .foot label { display:flex; align-items:center; gap: 6px; cursor: pointer; }
.ok { color: var(--ok); } .bad { color: var(--danger); }
.imgprev { width: 100%; max-height: 130px; object-fit: contain; border-radius: 10px; background: var(--bg-2); border: 1px solid var(--line); margin-bottom: 8px; }

/* Inline text editing bar */
.inbar { position: fixed; z-index: 12; display:flex; align-items:center; gap: 2px; padding: 4px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); animation: pop .15s ease-out; }
.inbar .btn { height: 26px; }

/* Toasts & modal */
.toasts { position: fixed; z-index: 40; left: 50%; bottom: 22px; transform: translateX(-50%); display:flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; }
.toast { pointer-events: auto; display:flex; align-items:center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: var(--bg); border: 1px solid var(--line); box-shadow: var(--shadow); color: var(--fg); font-weight: 500; animation: pop .2s ease-out; max-width: 520px; }
.toast.err { border-color: rgba(255,93,108,.5); } .toast.err .ic { color: var(--danger); }
.toast.ok .ic { color: var(--ok); }
.toast .act { color: var(--accent); font-weight: 700; margin-left: 6px; }
.modalbg { position: fixed; inset: 0; z-index: 50; background: rgba(8,8,14,.45); display:grid; place-items:center; animation: fade .15s; backdrop-filter: blur(2px); }
@keyframes fade { from { opacity: 0; } }
.modal { width: min(440px, calc(100vw - 40px)); background: var(--bg); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); padding: 20px; animation: pop .18s ease-out; }
.modal h3 { margin: 0 0 6px; font-size: 15px; }
.modal p { margin: 0 0 16px; color: var(--fg-2); }
.modal .acts { display:flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.shortcuts { display:grid; grid-template-columns: 1fr auto; gap: 7px 16px; }
.preview-pill { position: fixed; z-index: 11; top: 14px; left: 50%; transform: translateX(-50%); background: var(--warn); color: #241600; font-weight: 700; padding: 7px 14px; border-radius: 30px; box-shadow: var(--shadow); display:flex; gap: 8px; align-items:center; pointer-events: auto; }
.preview-pill button { background: rgba(0,0,0,.15); padding: 3px 9px; border-radius: 20px; font-weight: 700; }
.move-pill { position: fixed; z-index: 25; bottom: 22px; left: 50%; transform: translateX(-50%); background: var(--bg); color: var(--fg); border: 1px solid var(--accent);
  font-size: 12px; font-weight: 500; padding: 8px 12px; border-radius: 14px; box-shadow: var(--shadow); display:none; gap: 10px; align-items:center; pointer-events: auto; white-space: nowrap; }
.move-pill .mp-ic { color: var(--accent); display:grid; place-items:center; }
.move-pill .mp-acts { display:flex; gap: 6px; margin-left: 4px; }

/* Shopify-style Visual Customizer */
.kind-pill { display:inline-flex; align-items:center; gap:5px; padding: 2px 8px; border-radius: 20px; background: var(--accent-soft); color: var(--accent); font-size: 11px; font-weight: 700; letter-spacing: .01em; }
.acc { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; margin-bottom: 8px; overflow: hidden; }
.acc-h { width: 100%; display:flex; align-items:center; gap: 8px; padding: 10px 12px; font-weight: 650; font-size: 12.5px; color: var(--fg); text-align: left; }
.acc-h:hover { background: var(--bg-3); }
.acc-h .acc-ic { color: var(--accent); display:grid; place-items:center; }
.acc-h .acc-t { flex: 1; }
.acc-h .acc-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.acc-h .acc-ch { color: var(--fg-3); transition: transform .15s; }
.acc.open .acc-h .acc-ch { transform: rotate(90deg); }
.acc-b { padding: 4px 12px 12px; display: none; border-top: 1px solid var(--line); }
.acc.open .acc-b { display: block; padding-top: 10px; }

.vrow { margin-bottom: 10px; }
.vrow:last-child { margin-bottom: 0; }
.vlbl { display:flex; align-items:center; justify-content: space-between; margin-bottom: 5px; font-size: 11.5px; font-weight: 600; color: var(--fg-2); }
.vlbl .vval { font-variant-numeric: tabular-nums; color: var(--fg); font-weight: 650; font-size: 11px; background: var(--bg-3); padding: 1px 6px; border-radius: 5px; }
.vlbl .vrst { color: var(--fg-3); font-size: 11px; padding: 1px 5px; border-radius: 5px; margin-left: 6px; }
.vlbl .vrst:hover { color: var(--danger); background: rgba(255,93,108,.12); }

.palette { display:flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cswatch { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--line); cursor: pointer; position: relative; transition: transform .1s, border-color .1s; padding: 0; flex: none; }
.cswatch:hover { transform: scale(1.12); }
.cswatch.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.cswatch.trans { background-image: linear-gradient(45deg,#8885 25%,transparent 25%),linear-gradient(-45deg,#8885 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#8885 75%),linear-gradient(-45deg,transparent 75%,#8885 75%); background-size: 8px 8px; background-position: 0 0,0 4px,4px -4px,-4px 0; }
.cpick { width: 24px; height: 24px; border-radius: 50%; border: 2px dashed var(--fg-3); position: relative; overflow: hidden; display:grid; place-items:center; cursor: pointer; flex: none; color: var(--fg-2); }
.cpick input { position:absolute; inset: -6px; width: 38px; height: 38px; opacity: 0; cursor: pointer; }

.pills { display:flex; flex-wrap: wrap; gap: 4px; }
.pillbtn { flex: 1; min-width: 48px; padding: 6px 8px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); color: var(--fg-2); font-size: 11.5px; font-weight: 600; text-align: center; transition: background .12s, color .12s, border-color .12s; }
.pillbtn:hover { background: var(--bg-3); color: var(--fg); }
.pillbtn.on { background: var(--accent); color: #fff; border-color: transparent; }

.presets { display:grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.preset { padding: 8px 10px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); font-weight: 600; font-size: 11.5px; text-align: center; transition: transform .1s, border-color .12s; }
.preset:hover { transform: translateY(-1px); border-color: var(--accent); }

.icgrid { display:grid; grid-template-columns: repeat(6, 1fr); gap: 5px; max-height: 176px; overflow: auto; padding: 4px 2px; margin-top: 6px; }
.icpick { height: 38px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); color: var(--fg-2); display:grid; place-items:center; transition: background .12s, color .12s, border-color .12s; }
.icpick:hover { background: var(--bg-3); color: var(--fg); border-color: var(--accent); }
.icpick.on { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }

.fontcards { display:grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.fontcard { padding: 7px 9px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); text-align: left; color: var(--fg-2); font-size: 12px; }
.fontcard:hover { background: var(--bg-3); color: var(--fg); }
.fontcard.on { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.fontcard small { display:block; font-size: 10px; opacity: .7; font-family: Inter, system-ui, sans-serif; }

.slider-row { display:flex; align-items:center; gap: 8px; }
.slider-row input[type="range"] { flex: 1; accent-color: var(--accent); }
.subgrid { display:grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
`;

  PE.ui = { icon, h, CSS, ICONS: P };
})();
