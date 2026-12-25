/* Persistent Inspect Editor — in-page visual editor (toolbar, overlays, inspector panel).
 * UI lives in a closed Shadow DOM so site CSS/JS can't style or reach it.
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.editor) return;
  const { h, icon, CSS } = PE.ui;
  const U = PE.util, store = PE.store, S = PE.selector, A = PE.applier, H = PE.history;

  const VOID = new Set(['IMG', 'INPUT', 'BR', 'HR', 'META', 'LINK', 'AREA', 'BASE', 'COL', 'EMBED', 'SOURCE', 'TRACK', 'WBR', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'SELECT', 'TEXTAREA', 'SVG', 'svg', 'PATH', 'path']);
  const SECTION_NAMES = [['text', 'Text'], ['appearance', 'Appearance'], ['layout', 'Layout'], ['typography', 'Typography'], ['background', 'Background'], ['borders', 'Borders'], ['effects', 'Effects'], ['advanced', 'Advanced']];

  const state = {
    active: false, selecting: true, selected: null, hovered: null, panelOpen: false, autoOpened: false,
    tab: 'design', section: 'text', scope: null, moving: false, drag: null, inline: null, dock: 'right',
    tbDrag: null, fromPanel: false, changesFilter: 'page', changesQuery: '', lastContext: null, previewPill: null,
    openAcc: { icon: true, content: true, presets: true, position: true, colors: true, typo: false, spacing: false, shape: false },
    iconSearch: '', padSides: false, marSides: false, clipboard: null
  };
  let host = null, shadow = null, root = null, raf = 0;
  const els = {};
  let readyResolve; const ready = new Promise((r) => { readyResolve = r; });

  // ======================================================================
  // Mount / unmount
  // ======================================================================
  function mount() {
    if (host && host.isConnected) return;
    if (!host) {
      host = document.createElement('pe-editor-root');
      host.setAttribute('style', 'all:initial !important;position:fixed !important;top:0 !important;left:0 !important;width:0 !important;height:0 !important;z-index:2147483647 !important;display:block !important;contain:none !important;');
      shadow = host.attachShadow({ mode: 'closed' });
      try {
        const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); shadow.adoptedStyleSheets = [sheet];
      } catch (e) { const st = document.createElement('style'); st.textContent = CSS; shadow.appendChild(st); }
      root = h('div.pe');
      shadow.appendChild(root);
      els.ovM = h('div.ov-m'); els.ovP = h('div.ov-p');
      els.ovHover = h('div.ov.hover'); els.ovSel = h('div.ov.sel');
      els.tagHover = h('div.tag.hover'); els.tagSel = h('div.tag');
      els.dragHandle = h('div.drag-handle', { title: 'Drag with your mouse to move this element anywhere (hold Shift to snap 10px)', html: icon('move', 12) + '<span>Move</span>' });
      els.dragHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !state.selected || A.preview) return;
        e.preventDefault(); e.stopImmediatePropagation();
        startElementDrag(e, true);
      });
      els.dragCoords = h('div.drag-coords');
      els.movePill = h('div.move-pill', [
        h('span.mp-ic', { html: icon('move', 15) }),
        h('span', [
          h('strong', 'Moving element'),
          ' · Release or press ', h('span.kbd', 'Enter'), ' to finish · ',
          h('span.kbd', 'Esc'), ' to undo'
        ]),
        h('div.mp-acts', [
          h('button.btn.sm.primary', { onclick: () => { if (state.drag) state.drag.finish(true); else stopMoving(); } }, 'Done'),
          h('button.btn.sm.danger', { onclick: () => { if (state.drag) state.drag.finish(false); else { stopMoving(); doUndo(); } } }, 'Undo')
        ])
      ]);
      els.toasts = h('div.toasts'); els.modal = h('div');
      els.probe = h('div', { style: { display: 'none' } });
      els.file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      root.append(els.ovM, els.ovP, els.ovHover, els.ovSel, els.tagHover, els.tagSel, els.dragHandle, els.dragCoords, els.movePill, els.probe, els.file);
      buildToolbar();
      buildPanel();
      root.append(els.toasts, els.modal);
      // Keep focus-related mouse events inside our UI from being treated as page clicks.
      root.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('.inbar')) e.preventDefault(); });
    }
    applyTheme();
    (document.documentElement || document.body).appendChild(host);
  }

  function applyTheme() {
    if (!root) return;
    const t = store.settings.theme;
    const dark = t === 'dark' || (t !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('light', !dark);
  }

  async function activate(opts) {
    opts = opts || {};
    await ready;
    if (!state.active) {
      state.active = true;
      state.selecting = true;
      mount();
      placeToolbar();
      updateToolbar();
      loop();
      toast('Editing mode on — click any element to select it. Press ? for shortcuts.', 'cursor');
    }
    if (opts.panel) openPanel(opts.tab || state.tab);
    if (opts.select) select(opts.select);
    notifyState();
  }

  function deactivate() {
    if (!state.active) return;
    finishInline(true);
    stopMoving();
    if (A.preview) setPreview(false);
    state.active = false;
    state.selected = null; state.hovered = null;
    cancelAnimationFrame(raf);
    if (host) host.remove();
    notifyState();
  }

  function toggle(opts) { if (state.active && !(opts && opts.panel && !state.panelOpen)) deactivate(); else activate(opts); }

  function notifyState() {
    try { chrome.runtime.sendMessage({ type: 'editorState', active: state.active }, () => void chrome.runtime.lastError); } catch (e) { /* ignore */ }
  }

  // ======================================================================
  // Toolbar
  // ======================================================================
  function tbBtn(name, ic, tip, fn, extra) {
    const b = h('button.tb' + (extra ? '.' + extra : ''), { 'data-tip': tip, 'aria-label': tip, onclick: fn });
    b.innerHTML = U.toTrusted(icon(ic, 17) + (store.settings.toolbarLabels ? '<span class="lbl">' + U.escapeHTML(tip.split(' (')[0]) + '</span>' : ''));
    els['tb_' + name] = b;
    return b;
  }

  function buildToolbar() {
    const grip = h('div.grip', { title: 'Drag to move toolbar', html: icon('grip', 16) });
    grip.addEventListener('pointerdown', startToolbarDrag);
    const brand = h('div.brand', { html: icon('logo', 15) });
    els.status = h('div.status', [h('span.dot'), h('span.st', { text: 'Saved' })]);
    els.toolbar = h('div.toolbar', [
      grip, brand,
      tbBtn('select', 'cursor', 'Select element (S)', () => { state.selecting = !state.selecting; if (!state.selecting) hideHover(); stopMoving(); updateToolbar(); toast(state.selecting ? 'Select mode — click an element' : 'Interact mode — the page works normally; press S to select again', state.selecting ? 'cursor' : 'hand'); }),
      tbBtn('text', 'type', 'Edit text (T / double-click)', () => startInline(state.selected)),
      tbBtn('styles', 'palette', 'Customize', () => openPanel('design')),
      tbBtn('move', 'move', 'Move with mouse (M)', () => toggleMoving()),
      h('div.sep'),
      tbBtn('copy', 'copy', 'Copy element (Ctrl+C)', () => copyEl(state.selected)),
      tbBtn('paste', 'plus', 'Paste copied element (Ctrl+V)', () => pasteEl(state.selected)),
      tbBtn('dup', 'layers', 'Duplicate element (D)', () => duplicateEl(state.selected)),
      tbBtn('hide', 'eyeOff', 'Hide / show element (H)', () => toggleHide(state.selected)),
      tbBtn('delete', 'trash', 'Remove element (Del)', () => deleteEl(state.selected), 'danger'),
      h('div.sep'),
      tbBtn('undo', 'undo', 'Undo (Ctrl+Z)', () => doUndo()),
      tbBtn('redo', 'redo', 'Redo (Ctrl+Shift+Z)', () => doRedo()),
      h('div.sep'),
      els.status,
      tbBtn('preview', 'eye', 'Preview original page (V)', () => setPreview(!A.preview)),
      tbBtn('panel', 'sidebar', 'Customize panel (P)', () => state.panelOpen ? closePanel() : openPanel(state.tab)),
      tbBtn('exit', 'x', 'Exit editing mode (Esc)', () => deactivate(), 'danger')
    ]);
    root.appendChild(els.toolbar);
    store.onStatus(renderStatus);
  }

  function renderStatus(st) {
    if (!els.status) return;
    els.status.className = 'status ' + (st.state || '');
    const txt = els.status.querySelector('.st');
    if (st.state === 'saving') txt.textContent = 'Saving…';
    else if (st.state === 'error') { txt.textContent = 'Save failed'; toast(st.message, 'alert', 'err'); }
    else txt.textContent = 'Saved';
    els.status.title = st.state === 'error' ? st.message : ('All changes saved locally' + (st.message ? ' · ' + st.message : ''));
  }

  function placeToolbar() {
    const tb = els.toolbar;
    const pos = store.settings.toolbarPos;
    requestAnimationFrame(() => {
      const w = tb.offsetWidth || 600, hgt = tb.offsetHeight || 44;
      let x = pos ? pos.x : (window.innerWidth - w) / 2, y = pos ? pos.y : 14;
      x = Math.max(6, Math.min(window.innerWidth - w - 6, x));
      y = Math.max(6, Math.min(window.innerHeight - hgt - 6, y));
      tb.style.left = x + 'px'; tb.style.top = y + 'px';
      tb.classList.toggle('flip', y > window.innerHeight - 120);
    });
  }

  function startToolbarDrag(e) {
    e.preventDefault();
    const r = els.toolbar.getBoundingClientRect();
    state.tbDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    const move = (ev) => {
      const x = Math.max(4, Math.min(window.innerWidth - r.width - 4, ev.clientX - state.tbDrag.dx));
      const y = Math.max(4, Math.min(window.innerHeight - r.height - 4, ev.clientY - state.tbDrag.dy));
      els.toolbar.style.left = x + 'px'; els.toolbar.style.top = y + 'px';
      els.toolbar.classList.toggle('flip', y > window.innerHeight - 120);
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true);
      state.tbDrag = null;
      const rr = els.toolbar.getBoundingClientRect();
      store.saveSettings({ toolbarPos: { x: Math.round(rr.left), y: Math.round(rr.top) } }).catch(() => {});
    };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true);
  }

  function updateToolbar() {
    if (!els.toolbar) return;
    const has = !!(state.selected && state.selected.isConnected) && !A.preview;
    ['text', 'hide', 'delete', 'copy', 'dup', 'move'].forEach((k) => { els['tb_' + k].disabled = !has; });
    els.tb_paste.disabled = !has || !state.clipboard;
    els.tb_styles.disabled = A.preview;
    els.tb_select.classList.toggle('on', state.selecting && !A.preview);
    els.tb_select.disabled = A.preview;
    els.tb_move.classList.toggle('on', state.moving);
    els.tb_preview.classList.toggle('on', A.preview);
    els.tb_panel.classList.toggle('on', state.panelOpen);
    els.tb_undo.disabled = !H.canUndo || A.preview; els.tb_redo.disabled = !H.canRedo || A.preview;
    els.tb_undo.setAttribute('data-tip', H.canUndo ? 'Undo: ' + H.undoLabel + ' (Ctrl+Z)' : 'Undo (Ctrl+Z)');
    els.tb_redo.setAttribute('data-tip', H.canRedo ? 'Redo: ' + H.redoLabel + ' (Ctrl+Shift+Z)' : 'Redo (Ctrl+Shift+Z)');
    const hidden = has && isHiddenByMod(state.selected);
    els.tb_hide.innerHTML = U.toTrusted(icon(hidden ? 'eye' : 'eyeOff', 17));
    els.tb_hide.setAttribute('data-tip', hidden ? 'Show element (H)' : 'Hide element (H)');
  }

  // ======================================================================
  // Overlays
  // ======================================================================
  function loop() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (!state.active) return;
      drawSelected();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function setBox(div, r, show) {
    if (!show) { div.style.display = 'none'; return; }
    div.style.display = 'block';
    div.style.left = r.left + 'px'; div.style.top = r.top + 'px';
    div.style.width = Math.max(0, r.width) + 'px'; div.style.height = Math.max(0, r.height) + 'px';
  }

  function placeTag(tag, r, text, dim) {
    tag.style.display = 'block';
    tag.innerHTML = U.toTrusted(U.escapeHTML(text) + (dim ? '<span class="dim">' + U.escapeHTML(dim) + '</span>' : ''));
    const th = 22;
    let top = r.top - th - 4;
    if (top < 4) top = r.bottom + 4;
    if (top > window.innerHeight - th - 4) top = Math.max(4, r.top + 4);
    tag.style.top = top + 'px';
    tag.style.left = Math.max(4, Math.min(window.innerWidth - 200, r.left)) + 'px';
  }

  let lastSelKey = '';
  function drawSelected() {
    const el = state.selected;
    if (!el || !el.isConnected) {
      if (el && !el.isConnected) { state.selected = null; renderPanel(); updateToolbar(); }
      setBox(els.ovSel, null, false); setBox(els.ovM, null, false); setBox(els.ovP, null, false); els.tagSel.style.display = 'none';
      if (els.dragHandle) els.dragHandle.style.display = 'none';
      lastSelKey = '';
      return;
    }
    const r = el.getBoundingClientRect();
    const key = [r.left, r.top, r.width, r.height, state.moving, !!state.inline, !!state.drag].join(',');
    if (key === lastSelKey) return;
    lastSelKey = key;
    const visible = r.width > 0 || r.height > 0;
    setBox(els.ovSel, r, visible);
    els.ovSel.classList.toggle('moving', state.moving || !!state.drag);
    if (visible) {
      const cs = getComputedStyle(el);
      const m = ['top', 'right', 'bottom', 'left'].map((s) => parseFloat(cs['margin-' + s]) || 0);
      const p = ['top', 'right', 'bottom', 'left'].map((s) => parseFloat(cs['padding-' + s]) || 0);
      const b = ['top', 'right', 'bottom', 'left'].map((s) => parseFloat(cs['border-' + s + '-width']) || 0);
      setBox(els.ovM, { left: r.left - m[3], top: r.top - m[0], width: r.width + m[1] + m[3], height: r.height + m[0] + m[2] }, m.some(Boolean));
      setBox(els.ovP, { left: r.left + b[3], top: r.top + b[0], width: r.width - b[1] - b[3], height: r.height - b[0] - b[2] }, p.some(Boolean));
      els.ovP.style.clipPath = 'none';
      placeTag(els.tagSel, r, S.label(el), Math.round(r.width) + ' × ' + Math.round(r.height));
      if (els.dragHandle && !state.inline && !A.preview && el !== document.body) {
        els.dragHandle.style.display = 'flex';
        const hw = 66, hh = 22;
        let top = r.top - hh - 4;
        if (top < 4) top = r.bottom + 4;
        if (top > window.innerHeight - hh - 4) top = Math.max(4, r.top + 4);
        const left = Math.max(4, Math.min(window.innerWidth - hw - 4, r.right - hw));
        els.dragHandle.style.top = top + 'px';
        els.dragHandle.style.left = left + 'px';
      } else if (els.dragHandle) {
        els.dragHandle.style.display = 'none';
      }
    } else {
      setBox(els.ovM, null, false); setBox(els.ovP, null, false);
      if (els.dragHandle) els.dragHandle.style.display = 'none';
      placeTag(els.tagSel, { left: 12, top: 60, bottom: 60 }, S.label(el), 'hidden');
    }
  }

  function drawHover(el) {
    if (!el || el === state.selected) { hideHover(); return; }
    const r = el.getBoundingClientRect();
    setBox(els.ovHover, r, true);
    placeTag(els.tagHover, r, S.label(el), Math.round(r.width) + ' × ' + Math.round(r.height));
  }
  function hideHover() { if (!els.ovHover) return; setBox(els.ovHover, null, false); els.tagHover.style.display = 'none'; state.hovered = null; }

  // ======================================================================
  // Global event interception
  // ======================================================================
  function realTarget(e) {
    let t = e.composedPath ? e.composedPath()[0] : e.target;
    if (t && t.nodeType !== 1) t = t.parentElement;
    return t;
  }
  function fromUI(e) {
    if (!host) return false;
    if (e.target === host) return true;
    const p = e.composedPath ? e.composedPath() : [];
    return p.indexOf(host) !== -1;
  }
  /** Climbs out of page shadow roots and SVG child shapes so icons select cleanly. */
  function pageElement(t) {
    while (t && t.getRootNode && t.getRootNode() !== document) {
      const r = t.getRootNode();
      t = r && r.host ? r.host : null;
    }
    if (!t || t.nodeType !== 1) return null;
    if (t.namespaceURI === 'http://www.w3.org/2000/svg' && t.tagName.toLowerCase() !== 'svg') {
      const svg = t.closest && t.closest('svg');
      if (svg) t = svg;
    }
    if (t === document.documentElement) return document.body;
    return t;
  }

  function onPointerish(e) {
    if (!state.active) return;
    if (fromUI(e)) return;
    const t = realTarget(e);
    // Inline text editing: let the browser place the caret, but block navigation.
    if (state.inline) {
      if (state.inline.el.contains(t)) {
        if (e.type === 'click' || e.type === 'auxclick') e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.type === 'mousedown' || e.type === 'pointerdown') finishInline(true);
    }
    if (!state.selecting || A.preview) return;
    // Direct drag-to-move: works automatically on the selected element (or whenever Move mode is active)
    if (state.selected && state.selected !== document.body && e.type === 'pointerdown' && state.selected.contains(t) && e.button === 0) {
      e.preventDefault(); e.stopImmediatePropagation();
      startElementDrag(e, state.moving);
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click' && e.button === 0) {
      if (state.justDragged) { state.justDragged = false; return; }
      const el = pageElement(t);
      if (el) select(el);
    } else if (e.type === 'dblclick') {
      const el = pageElement(t);
      if (el) { select(el); startInline(el); }
    }
  }

  function onMouseMove(e) {
    if (!state.active || state.tbDrag || state.drag) return;
    if (fromUI(e) || !state.selecting || A.preview || state.inline) { hideHover(); return; }
    const el = pageElement(realTarget(e));
    if (el !== state.hovered) { state.hovered = el; drawHover(el); }
  }

  function onKey(e) {
    if (!state.active) return;
    if (fromUI(e)) {
      // Keep site keyboard shortcuts from firing while typing in our UI.
      e.stopImmediatePropagation();
      if (e.type === 'keydown') routeUiKey(e);
      return;
    }
    if (state.inline) {
      e.stopImmediatePropagation();
      if (e.type !== 'keydown') return;
      if (e.key === 'Escape') { e.preventDefault(); finishInline(false); }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishInline(true); }
      return;
    }
    if (e.type !== 'keydown') return;
    const tgt = realTarget(e);
    if (!state.selecting && isTyping(tgt)) return; // interact mode: let the page's inputs work
    if (handleShortcut(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  function isTyping(t) {
    if (!t) return false;
    return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
  }

  function routeUiKey(e) {
    // Our shadow root is closed, so composedPath() hides its internals from window listeners;
    // the focused element inside it is the real key target.
    const real = (shadow && shadow.activeElement) || root;
    let n = real;
    while (n && n !== root) {
      if (n.__peKeydown && n.__peKeydown(e) === true) { e.preventDefault(); return; }
      n = n.parentNode;
    }
    if (isTyping(real)) {
      if (e.key === 'Escape') { real.blur(); e.preventDefault(); }
      return;
    }
    if (handleShortcut(e)) e.preventDefault();
  }

  function handleShortcut(e) {
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const kl = k.toLowerCase();
      if (kl === 'z' && !e.shiftKey) { doUndo(); return true; }
      if (kl === 'y' || (kl === 'z' && e.shiftKey)) { doRedo(); return true; }
      if (kl === 'c' && state.selected && !A.preview) { copyEl(state.selected); return true; }
      if (kl === 'v' && state.selected && state.clipboard && !A.preview) { pasteEl(state.selected); return true; }
      return false;
    }
    if (e.altKey) return false;
    if (state.drag) {
      if (k === 'Enter') { state.drag.finish(true); return true; }
      if (k === 'Escape') { state.drag.finish(false); return true; }
      return false;
    }
    if (A.preview) { if (k === 'v' || k === 'Escape') { setPreview(false); return true; } return false; }
    const sel = state.selected && state.selected.isConnected ? state.selected : null;
    if (state.moving && sel) {
      if (k === 'Enter') { stopMoving(); toast('Position saved', 'check', 'ok'); return true; }
      if (/^Arrow/.test(k)) {
        const step = e.shiftKey ? 10 : 1;
        nudge(sel, k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0);
        return true;
      }
    }
    switch (k) {
      case 'Escape':
        if (state.modalOpen) return false;
        if (state.moving) stopMoving();
        else if (sel) select(null);
        else deactivate();
        return true;
      case 'Delete': case 'Backspace': if (sel) { deleteEl(sel); return true; } return false;
      case 'h': case 'H': if (sel) { toggleHide(sel); return true; } return false;
      case 'd': case 'D': if (sel) { duplicateEl(sel); return true; } return false;
      case 't': case 'T': case 'Enter': if (sel) { startInline(sel); return true; } return false;
      case 's': case 'S': els.tb_select.click(); return true;
      case 'p': case 'P': state.panelOpen ? closePanel() : openPanel(state.tab); return true;
      case 'm': case 'M': if (sel) { toggleMoving(); return true; } return false;
      case 'v': case 'V': setPreview(true); return true;
      case '?': showShortcuts(); return true;
      case 'ArrowUp': if (sel && sel.parentElement && sel.parentElement !== document.documentElement) { select(sel.parentElement); return true; } return false;
      case 'ArrowDown': if (sel && sel.firstElementChild) { select(sel.firstElementChild); return true; } return false;
      case 'ArrowLeft': if (sel && sel.previousElementSibling) { select(sel.previousElementSibling); return true; } return false;
      case 'ArrowRight': if (sel && sel.nextElementSibling) { select(sel.nextElementSibling); return true; } return false;
      default: return false;
    }
  }

  function installGlobalListeners() {
    const opts = { capture: true };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'touchstart', 'touchend', 'submit'].forEach((t) => window.addEventListener(t, onPointerish, opts));
    window.addEventListener('mousemove', onMouseMove, opts);
    ['keydown', 'keyup', 'keypress'].forEach((t) => window.addEventListener(t, onKey, opts));
    window.addEventListener('contextmenu', (e) => { state.lastContext = pageElement(realTarget(e)); }, opts);
    window.addEventListener('resize', () => { if (state.active) placeToolbar(); });
    try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) { /* ignore */ }
  }

  // ======================================================================
  // Selection
  // ======================================================================
  function select(el) {
    if (el && U.isOwnNode(el)) return;
    if (state.inline && state.inline.el !== el) finishInline(true);
    if (state.moving && el !== state.selected) stopMoving();
    state.selected = el || null;
    lastSelKey = '';
    hideHover();
    state.scope = null;
    if (el && !state.panelOpen && !state.autoOpened) { state.autoOpened = true; openPanel('design'); }
    else renderPanel();
    updateToolbar();
  }

  // ======================================================================
  // Mod helpers
  // ======================================================================
  function modKey(t, type, sub) { return t.key + '|' + type + (sub ? '|' + sub : ''); }
  function scopeNow(el) {
    if (state.scope) return state.scope;
    const existing = el ? A.modsForElement(el)[0] : null;
    return existing ? existing.scope : (store.settings.defaultScope || 'site');
  }
  function findMod(el, type, sub) { return store.findByKey(modKey(S.describe(el), type, sub)); }

  function buildChange(el, type, sub, data, label) {
    const t = S.describe(el);
    const key = modKey(t, type, sub);
    const ex = store.findByKey(key);
    const now = Date.now();
    const after = ex
      ? Object.assign(U.clone(ex), { data, label, updatedAt: now, enabled: true })
      : { id: U.uid('m'), type, key, target: U.clone(t), scope: scopeNow(el), path: location.pathname, enabled: true, label, data, createdAt: now, updatedAt: now };
    return { kind: 'mod', id: after.id, before: ex ? U.clone(ex) : null, after };
  }

  function commit(changes, label, opts) {
    state.fromPanel = true;
    try { return H.commit(changes, label, opts); } finally { state.fromPanel = false; updateToolbar(); }
  }

  function upsert(el, type, sub, data, label, opts) { return commit([buildChange(el, type, sub, data, label)], label, opts); }

  function removeMods(mods, label) {
    if (!mods.length) return;
    commit(mods.map((m) => ({ kind: 'mod', id: m.id, before: U.clone(m), after: null })), label);
  }

  function setStyle(el, prop, value, coalesce) {
    if (!el) return;
    value = String(value == null ? '' : value).trim();
    const t = S.describe(el);
    const co = coalesce === false ? null : { coalesce: 'style|' + t.key + '|' + prop };
    if (!value) {
      const ex = findMod(el, 'style', prop);
      if (ex) commit([{ kind: 'mod', id: ex.id, before: U.clone(ex), after: null }], 'Reset ' + prop, co);
      return;
    }
    // Validate the value before saving (detached element: CSSOM parsing only)
    const v = validator.style;
    v.cssText = '';
    v.setProperty(prop, value);
    if (!v.getPropertyValue(prop) && CSS_SUPPORTS(prop, value) === false) { flashInvalid(prop); return; }
    upsert(el, 'style', prop, { prop, value }, prop + ': ' + value, co);
  }
  const validator = document.createElement('div');
  function CSS_SUPPORTS(p, v) { try { return window.CSS && CSS.supports ? CSS.supports(p, v) : null; } catch (e) { return null; } }
  function flashInvalid(prop) { const f = root.querySelector('.field[data-prop="' + prop + '"] .inp'); if (f) { f.style.borderColor = 'var(--danger)'; setTimeout(() => { f.style.borderColor = ''; }, 900); } }

  function setAttr(el, name, value) {
    name = String(name || '').trim().toLowerCase();
    if (!name) return;
    if (value != null && !U.isSafeAttribute(name, value)) { toast('Blocked: "' + name + '" is not allowed (scripts, event handlers and javascript: URLs are never saved).', 'alert', 'err'); return; }
    if (name.startsWith('on')) { toast('Event handler attributes are blocked for safety.', 'alert', 'err'); return; }
    upsert(el, 'attr', name, { name, value }, value == null ? 'Remove ' + name : name + '="' + String(value).slice(0, 60) + '"', { coalesce: 'attr|' + S.describe(el).key + '|' + name });
  }

  function curStyle(el, prop) {
    const m = findMod(el, 'style', prop);
    if (m) return { value: m.data.value, mod: m };
    return { value: getComputedStyle(el).getPropertyValue(prop).trim(), mod: null };
  }

  function isHiddenByMod(el) { return !!(findMod(el, 'hide') || findMod(el, 'delete')); }

  // ======================================================================
  // Element actions
  // ======================================================================
  function toggleHide(el) {
    if (!el) return;
    const hm = findMod(el, 'hide'), dm = findMod(el, 'delete');
    if (hm || dm) { removeMods([hm, dm].filter(Boolean), 'Show ' + S.label(el)); toast('Element shown', 'eye', 'ok'); }
    else { upsert(el, 'hide', '', {}, 'Hide ' + S.label(el)); toast('Element hidden — find it in the Changes tab to show it again', 'eyeOff', 'ok', { label: 'Undo', fn: doUndo }); }
    renderPanel();
  }

  function deleteEl(el) {
    if (!el) return;
    if (el === document.body || el === document.documentElement) { toast('The page root cannot be deleted.', 'alert', 'err'); return; }
    const cloneId = el.getAttribute('data-pe-clone');
    if (cloneId) {
      // Deleting an element we inserted removes the insertion (and edits inside it).
      const ins = store.getMod(cloneId);
      const inner = store.data.mods.filter((m) => m.id !== cloneId && m.target && (m.target.sel || '').indexOf('[data-pe-clone="' + cloneId + '"]') === 0);
      if (ins) { select(null); removeMods([ins].concat(inner), 'Delete inserted element'); toast('Inserted element removed', 'trash', 'ok', { label: 'Undo', fn: doUndo }); return; }
    }
    upsert(el, 'delete', '', {}, 'Delete ' + S.label(el));
    select(null);
    toast('Element deleted', 'trash', 'ok', { label: 'Undo', fn: doUndo });
  }

  function cleanCloneHTML(el) {
    const c = el.cloneNode(true);
    const all = [c].concat(Array.from(c.querySelectorAll('*')));
    all.forEach((n) => {
      n.removeAttribute('id');
      Array.from(n.attributes).forEach((a) => { if (a.name.startsWith('data-pe-') || a.name === 'contenteditable') n.removeAttribute(a.name); });
    });
    return U.sanitizeHTML(c.outerHTML);
  }

  function copyEl(el) {
    if (!el) return;
    if (el === document.body || el === document.documentElement) { toast('The whole page cannot be copied.', 'alert', 'err'); return; }
    const html = cleanCloneHTML(el);
    if (html.length > 400000) { toast('This element is too large to copy.', 'alert', 'err'); return; }
    const kind = detectKind(el);
    const label = (KIND_LABELS[kind] && KIND_LABELS[kind][0]) || 'Element';
    state.clipboard = { html, label };
    updateToolbar();
    renderPanel();
    toast(label + ' copied — select any spot and click Paste (Ctrl+V)', 'copy', 'ok');
  }

  function pasteEl(el) {
    if (!el || !state.clipboard) { toast('Copy an element first.', 'alert'); return; }
    insertHTML(el, state.clipboard.html, 'afterend', 'Paste ' + state.clipboard.label);
    toast(state.clipboard.label + ' pasted', 'check', 'ok', { label: 'Undo', fn: doUndo });
  }

  function duplicateEl(el) {
    if (!el) return;
    if (el === document.body || el === document.documentElement) { toast('The page root cannot be duplicated.', 'alert', 'err'); return; }
    const html = cleanCloneHTML(el);
    if (html.length > 400000) { toast('Element is too large to duplicate (> 400 KB of HTML).', 'alert', 'err'); return; }
    const t = S.describe(el), now = Date.now();
    const m = { id: U.uid('m'), type: 'insert', key: U.uid('ins'), target: U.clone(t), scope: scopeNow(el), path: location.pathname, enabled: true, label: 'Duplicate ' + S.label(el), data: { html, position: 'afterend', kind: 'duplicate' }, createdAt: now, updatedAt: now };
    commit([{ kind: 'mod', id: m.id, before: null, after: m }], m.label);
    const node = A.nodeFor(m.id);
    if (node) select(node);
    toast('Element duplicated', 'copy', 'ok', { label: 'Undo', fn: doUndo });
  }

  function insertHTML(el, html, position, label) {
    html = U.sanitizeHTML(html || '').trim();
    if (!html) { toast('Nothing to insert — the HTML was empty after removing unsafe content.', 'alert', 'err'); return; }
    const t = S.describe(el), now = Date.now();
    const m = { id: U.uid('m'), type: 'insert', key: U.uid('ins'), target: U.clone(t), scope: scopeNow(el), path: location.pathname, enabled: true, label: label || 'Insert element', data: { html, position, kind: 'insert' }, createdAt: now, updatedAt: now };
    commit([{ kind: 'mod', id: m.id, before: null, after: m }], m.label);
    const node = A.nodeFor(m.id);
    if (node) select(node); else toast(A.errorFor(m.id) || 'Could not insert element', 'alert', 'err');
  }

  function moveEl(el, dir) {
    if (!el) return;
    const sib = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    if (!sib || U.isOwnNode(sib)) { toast(dir < 0 ? 'Already the first element in its container' : 'Already the last element in its container', 'alert'); return; }
    const data = { anchor: U.clone(S.describe(sib)), position: dir < 0 ? 'beforebegin' : 'afterend' };
    upsert(el, 'move', '', data, (dir < 0 ? 'Move up ' : 'Move down ') + S.label(el));
    lastSelKey = '';
  }

  function resetElement(el) {
    const mods = A.modsForElement(el);
    if (!mods.length) { toast('This element has no saved changes.', 'check'); return; }
    removeMods(mods, 'Reset ' + S.label(el));
    toast('Removed ' + mods.length + ' change' + (mods.length > 1 ? 's' : '') + ' from this element', 'reset', 'ok', { label: 'Undo', fn: doUndo });
    renderPanel();
  }

  // ---- Drag to move (CSS translate) ------------------------------------------
  function updateMovePill() {
    if (!els.movePill) return;
    els.movePill.style.display = (state.moving || (state.drag && state.drag.started)) ? 'flex' : 'none';
  }

  function toggleMoving() {
    if (!state.selected) return;
    if (state.drag) state.drag.finish(true);
    state.moving = !state.moving; lastSelKey = '';
    updateToolbar(); updateMovePill();
  }
  function stopMoving() {
    if (state.drag) state.drag.finish(true);
    if (state.moving) { state.moving = false; lastSelKey = ''; updateToolbar(); updateMovePill(); renderPanel(); }
  }

  function parseTranslate(v) {
    if (!v || v === 'none') return [0, 0];
    const p = v.split(/\s+/);
    return [parseFloat(p[0]) || 0, parseFloat(p[1]) || 0];
  }

  function setTranslateXY(el, x, y, coalesce) {
    const ch = [];
    if (getComputedStyle(el).display === 'inline') {
      ch.push(buildChange(el, 'style', 'display', { prop: 'display', value: 'inline-block' }, 'display: inline-block'));
    }
    ch.push(buildChange(el, 'style', 'translate', { prop: 'translate', value: x + 'px ' + y + 'px' }, 'Move (' + x + 'px, ' + y + 'px)'));
    commit(ch, 'Move ' + S.label(el), coalesce ? { coalesce: 'move|' + S.describe(el).key } : null);
  }

  function startElementDrag(e, immediate) {
    if (state.drag && state.drag.finish) state.drag.finish(true);
    const el = state.selected;
    if (!el || el === document.body) return;
    const ov = el.style.getPropertyValue('translate'), op = el.style.getPropertyPriority('translate');
    const od = el.style.getPropertyValue('display'), odp = el.style.getPropertyPriority('display');
    const wasInline = getComputedStyle(el).display === 'inline';
    const base = parseTranslate(curStyle(el, 'translate').value);
    let done = false;

    const dragObj = { x: e.clientX, y: e.clientY, base, ov, op, od, odp, wasInline, cur: base, started: !!immediate, finish: null };
    state.drag = dragObj;

    const showCoords = (ev, nx, ny) => {
      if (!els.dragCoords) return;
      els.dragCoords.style.display = 'block';
      els.dragCoords.textContent = 'X: ' + (nx >= 0 ? '+' : '') + nx + 'px   Y: ' + (ny >= 0 ? '+' : '') + ny + 'px';
      els.dragCoords.style.left = Math.min(window.innerWidth - 150, ev.clientX + 14) + 'px';
      els.dragCoords.style.top = Math.max(8, ev.clientY - 34) + 'px';
    };

    const blockNativeDrag = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); };

    const move = (ev) => {
      if (done) return;
      // If mouse button was already released (e.g. outside window), stop dragging immediately!
      if (typeof ev.buttons === 'number' && ev.buttons === 0 && dragObj.started) {
        finish(true, ev);
        return;
      }
      const dx = ev.clientX - dragObj.x, dy = ev.clientY - dragObj.y;
      if (!dragObj.started) {
        if (Math.hypot(dx, dy) < 4) return;
        dragObj.started = true;
        if (els.dragHandle) els.dragHandle.classList.add('dragging');
        updateMovePill();
      }
      ev.preventDefault(); ev.stopImmediatePropagation();
      let nx = Math.round(base[0] + dx), ny = Math.round(base[1] + dy);
      if (ev.shiftKey) { nx = Math.round(nx / 10) * 10; ny = Math.round(ny / 10) * 10; }
      dragObj.cur = [nx, ny];
      PE.editingLock = el;
      A.mutate(() => {
        if (wasInline) el.style.setProperty('display', 'inline-block', 'important');
        el.style.setProperty('translate', nx + 'px ' + ny + 'px', 'important');
      });
      showCoords(ev, nx, ny);
    };

    const onDragKey = (ev) => {
      if (done || !dragObj.started) return;
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopImmediatePropagation(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); finish(false); }
    };

    const onUp = (ev) => finish(true, ev);
    const onCancel = () => finish(false);

    function finish(save, ev) {
      if (done) return;
      done = true;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onUp, true);
      window.removeEventListener('dragstart', blockNativeDrag, true);
      window.removeEventListener('keydown', onDragKey, true);
      if (els.dragHandle) els.dragHandle.classList.remove('dragging');
      if (els.dragCoords) els.dragCoords.style.display = 'none';
      const wasStarted = dragObj.started;
      state.drag = null;
      PE.editingLock = null;
      updateMovePill();
      if (!wasStarted) return;
      if (ev) { ev.preventDefault(); ev.stopImmediatePropagation(); }
      state.justDragged = true;
      setTimeout(() => { state.justDragged = false; }, 120);
      // Restore pre-drag inline styles cleanly, then commit if saving
      A.mutate(() => {
        if (dragObj.ov) el.style.setProperty('translate', dragObj.ov, dragObj.op); else el.style.removeProperty('translate');
        if (dragObj.wasInline) { if (dragObj.od) el.style.setProperty('display', dragObj.od, dragObj.odp); else el.style.removeProperty('display'); }
      });
      if (save && (dragObj.cur[0] !== dragObj.base[0] || dragObj.cur[1] !== dragObj.base[1])) {
        setTranslateXY(el, dragObj.cur[0], dragObj.cur[1], false);
        toast('Position saved (X: ' + dragObj.cur[0] + 'px, Y: ' + dragObj.cur[1] + 'px) · Press Ctrl+Z to undo', 'move', 'ok', { label: 'Undo', fn: doUndo });
      } else {
        A.applyAll();
        if (!save) toast('Move cancelled', 'undo');
      }
      renderPanel();
    }

    dragObj.finish = finish;
    if (dragObj.started) {
      if (els.dragHandle) els.dragHandle.classList.add('dragging');
      updateMovePill();
    }
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onUp, true);
    window.addEventListener('dragstart', blockNativeDrag, true);
    window.addEventListener('keydown', onDragKey, true);
  }

  function nudge(el, dx, dy) {
    const b = parseTranslate(curStyle(el, 'translate').value);
    setTranslateXY(el, b[0] + dx, b[1] + dy, true);
  }

  function visibleTextWithoutIcons(el) {
    const SKIP = { SVG: 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1 };
    const parts = [];
    const walk = (node) => {
      for (const c of Array.from(node.childNodes || [])) {
        if (c.nodeType === 3) parts.push(c.nodeValue || '');
        else if (c.nodeType === 1 && !SKIP[c.tagName.toUpperCase()]) walk(c);
      }
    };
    walk(el);
    return parts.join('').replace(/\s+/g, ' ').trim();
  }

  // ---- Popup text editing (safe — never moves the element) ---------------------
  function startInline(el) {
    if (!el) { toast('Select an element first.', 'cursor'); return; }
    if (A.preview) return;
    if (VOID.has(el.tagName)) { toast('This item does not have editable text.', 'alert'); openPanel('design'); return; }
    stopMoving();
    if (state.modalOpen) return;

    const kind = detectKind(el);
    const titleLabel = (KIND_LABELS[kind] && KIND_LABELS[kind][0]) || 'Text';
    const contentMod = findMod(el, 'content');
    const linkEl = el.closest('a');
    const origText = (el.children && el.children.length) ? visibleTextWithoutIcons(el) : (el.textContent || '');
    const origHref = linkEl ? (linkEl.getAttribute('href') || '') : '';

    let close;
    const ta = h('textarea.ta', {
      value: origText,
      rows: origText.length > 80 ? 6 : 4,
      placeholder: 'Type your text here…',
      style: { fontSize: '13.5px', lineHeight: '1.5' }
    });
    const hrefInp = linkEl ? h('input.inp', {
      value: origHref,
      placeholder: 'https://example.com',
      spellcheck: 'false',
      style: { marginTop: '4px' }
    }) : null;

    const save = () => {
      const nextText = ta.value;
      const changes = [];
      if (nextText !== origText) {
        changes.push(buildChange(el, 'content', '', { text: nextText }, 'Edit ' + titleLabel.toLowerCase() + ' text'));
      }
      if (linkEl && hrefInp && hrefInp.value.trim() !== origHref) {
        const u = hrefInp.value.trim();
        if (u && !U.isSafeUrl(u)) { toast('That link URL is not allowed.', 'alert', 'err'); return; }
        changes.push(buildChange(linkEl, 'attr', 'href', { name: 'href', value: u || null }, 'Change link URL'));
      }
      close();
      if (changes.length) {
        commit(changes, 'Edit ' + titleLabel.toLowerCase());
        toast('Text saved', 'check', 'ok', { label: 'Undo', fn: doUndo });
        renderPanel();
      }
    };

    ta.__peKeydown = (e) => {
      if (e.key === 'Escape') { close(); return true; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { save(); return true; }
      return false;
    };
    if (hrefInp) {
      hrefInp.__peKeydown = (e) => {
        if (e.key === 'Escape') { close(); return true; }
        if (e.key === 'Enter') { save(); return true; }
        return false;
      };
    }

    const box = h('div.modal', [
      h('h3', 'Edit ' + titleLabel),
      h('p', 'Edit the text safely below without moving anything on the page. Press Ctrl+Enter to save or Esc to cancel.'),
      h('div.vrow', [h('div.vlbl', [h('span', 'Content')]), ta]),
      linkEl ? h('div.vrow', { style: { marginTop: '10px' } }, [h('div.vlbl', [h('span', 'Link destination (optional)')]), hrefInp]) : null,
      h('div.acts', [
        contentMod ? h('button.btn.danger', { style: { marginRight: 'auto' }, onclick: () => { removeMods([contentMod], 'Restore original text'); close(); toast('Original text restored', 'reset', 'ok'); renderPanel(); } }, 'Restore Original') : null,
        h('button.btn', { onclick: () => close() }, 'Cancel'),
        h('button.btn.primary', { onclick: save, html: icon('check', 14) + ' Save Text' })
      ])
    ]);
    close = modal(box);
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 20);
  }

  function finishInline() { /* popup editor handles save/cancel directly */ }

  // ---- Undo / redo / preview -------------------------------------------------
  function doUndo() {
    finishInline(true);
    const e = H.undo();
    if (e) toast('Undid: ' + e.label, 'undo'); else toast('Nothing to undo', 'undo');
    afterHistory();
  }
  function doRedo() {
    const e = H.redo();
    if (e) toast('Redid: ' + e.label, 'redo'); else toast('Nothing to redo', 'redo');
    afterHistory();
  }
  function afterHistory() {
    if (state.selected && !state.selected.isConnected) state.selected = null;
    lastSelKey = '';
    renderPanel(); updateToolbar();
  }

  function setPreview(on) {
    if (on) { finishInline(true); stopMoving(); hideHover(); }
    A.setPreview(on);
    if (state.previewPill) { state.previewPill.remove(); state.previewPill = null; }
    if (on && root) {
      state.previewPill = h('div.preview-pill', [h('span', { html: icon('eye', 15) }), 'Previewing the original page', h('button', { onclick: () => setPreview(false) }, 'Show my changes')]);
      root.appendChild(state.previewPill);
    }
    updateToolbar(); renderPanel();
  }

  // ======================================================================
  // Panel
  // ======================================================================
  function buildPanel() {
    els.tabs = h('div.tabs');
    els.pb = h('div.pb');
    const dockBtn = h('button.iconbtn', { title: 'Dock left / right', html: icon('dock', 15), onclick: () => { state.dock = state.dock === 'right' ? 'left' : 'right'; els.panel.classList.toggle('left', state.dock === 'left'); } });
    els.panel = h('aside.panel', { style: { display: 'none' } }, [
      h('div.ph', [
        h('div.title', [h('span.brand', { html: icon('logo', 13) }), 'Customize']),
        h('button.iconbtn', { title: 'Keyboard shortcuts (?)', html: icon('keyboard', 15), onclick: showShortcuts }),
        h('button.iconbtn', { title: 'Open dashboard', html: icon('grid', 15), onclick: openDashboard }),
        dockBtn,
        h('button.iconbtn', { title: 'Close panel (P)', html: icon('x', 15), onclick: closePanel })
      ]),
      els.tabs, els.pb
    ]);
    root.appendChild(els.panel);
  }

  function openPanel(tab, section) {
    if (!state.active) { activate({ panel: true, tab }); return; }
    state.panelOpen = true;
    if (tab && (tab === 'design' || tab === 'changes' || tab === 'history')) state.tab = tab;
    if (section) state.section = section;
    els.panel.style.display = 'flex';
    renderPanel(); updateToolbar();
  }
  function closePanel() { state.panelOpen = false; if (els.panel) els.panel.style.display = 'none'; updateToolbar(); }

  function renderTabs() {
    const unresolved = A.unresolvedList().length;
    const pageCount = store.activeMods().length;
    const tabs = [['design', 'Customize'], ['changes', 'Changes', pageCount, unresolved], ['history', 'History']];
    if (state.tab !== 'design' && state.tab !== 'changes' && state.tab !== 'history') state.tab = 'design';
    els.tabs.textContent = '';
    for (const t of tabs) {
      const b = h('button.tab' + (state.tab === t[0] ? '.on' : ''), { onclick: () => { state.tab = t[0]; renderPanel(); } }, [t[1]]);
      if (t[3]) b.appendChild(h('span.badge.err', { title: t[3] + ' change(s) could not find their element' }, String(t[3])));
      else if (t[2]) b.appendChild(h('span.badge', String(t[2])));
      els.tabs.appendChild(b);
    }
  }

  let renderQueued = false;
  function renderPanel() {
    if (!state.panelOpen || !els.pb) return;
    if (renderQueued) return;
    renderQueued = true;
    Promise.resolve().then(() => { renderQueued = false; doRender(); });
  }

  function doRender() {
    if (!state.panelOpen) return;
    const scroll = els.pb.scrollTop;
    const prevTab = els.pb.dataset.tab;
    renderTabs();
    els.pb.textContent = '';
    els.pb.dataset.tab = state.tab;
    try {
      if (A.preview) els.pb.appendChild(h('div.banner.info', [h('span', { html: icon('eye', 15) }), h('div', 'Preview mode shows the original page. Your changes are safe — exit preview to keep editing.')]));
      if (store.data && !store.data.enabled) els.pb.appendChild(h('div.banner', [h('span', { html: icon('alert', 15) }), h('div', ['Modifications are disabled for this site. ', h('button.btn.sm', { onclick: () => setSiteEnabled(true) }, 'Enable')])]));
      if (!store.settings.globalEnabled) els.pb.appendChild(h('div.banner', [h('span', { html: icon('alert', 15) }), h('div', 'Modifications are globally disabled in Settings.')]));
      ({ design: renderDesign, html: renderHTML, css: renderCSS, changes: renderChanges, history: renderHistory })[state.tab]();
    } catch (e) {
      console.error('[Persistent Editor]', e);
      els.pb.appendChild(h('div.banner.err', 'Something went wrong rendering this panel: ' + e.message));
    }
    if (prevTab === state.tab) els.pb.scrollTop = scroll;
  }

  function emptySelection() {
    return h('div.empty', [
      h('div.big', { html: icon('cursor', 26) }),
      h('h4', 'Select an element'),
      h('div', ['Hover the page and click any element to edit it. Double-click to edit text directly.']),
      h('div', { style: { marginTop: '14px', display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' } }, [
        h('span.kbd', 'S'), ' select ', h('span.kbd', 'T'), ' text ', h('span.kbd', 'H'), ' hide ', h('span.kbd', '↑'), ' parent'
      ])
    ]);
  }

  function detectKind(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'svg') return 'icon';
    if (tag === 'img') return 'image';
    if ((tag === 'i' || tag === 'span') && !U.normText(el.textContent, 4)) {
      const cls = String(el.getAttribute('class') || '');
      if (el.querySelector('svg') || /\b(fa|fas|far|fab|bi|ri-|ti-|lucide|icon|material-icons|material-symbols|glyphicon)\b/i.test(cls)) return 'icon';
    }
    if (tag === 'button' || (tag === 'input' && /^(submit|button|reset)$/i.test(el.type)) || el.getAttribute('role') === 'button') return 'button';
    if (tag === 'a') {
      const cs = getComputedStyle(el);
      const bg = cs.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && parseFloat(cs.paddingLeft) >= 8) return 'button';
      return 'link';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return 'input';
    if (/^(p|span|li|label|blockquote|strong|em|small|b|u|code|figcaption|dt|dd)$/.test(tag)) return 'text';
    return 'section';
  }

  const KIND_LABELS = {
    icon: ['Icon', 'logo'], image: ['Image', 'image'], button: ['Button', 'cursor'],
    link: ['Link', 'link'], heading: ['Heading', 'type'], input: ['Form Field', 'type'],
    text: ['Text', 'type'], section: ['Section / Box', 'layers']
  };

  function elementHeader(el) {
    const mods = A.modsForElement(el);
    const kind = detectKind(el);
    const kl = KIND_LABELS[kind] || ['Element', 'layers'];
    const scope = scopeNow(el);
    const qb = (ic, tip, fn, cls) => h('button.iconbtn' + (cls ? '.' + cls : ''), { title: tip, html: icon(ic, 15), onclick: fn });
    return h('div.elhead', [
      h('div.row1', [
        h('span.kind-pill', [h('span', { html: icon(kl[1], 12) }), kl[0]]),
        mods.length ? h('span.badge', { style: { background: 'var(--accent-soft)', color: 'var(--accent)', borderRadius: '10px', padding: '1px 7px', fontSize: '11px', fontWeight: '600' } }, mods.length + ' edit' + (mods.length > 1 ? 's' : '')) : null,
        h('div', { style: { flex: '1' } }),
        h('div.seg', { title: 'Apply changes to the whole website or only this page' }, [
          h('button' + (scope === 'site' ? '.on' : ''), { onclick: () => setScope(el, 'site') }, 'Site'),
          h('button' + (scope === 'page' ? '.on' : ''), { onclick: () => setScope(el, 'page') }, 'Page')
        ])
      ]),
      h('div.btnrow', { style: { margin: '8px 0 4px' } }, [
        h('button.btn.sm', { style: { flex: '1' }, title: 'Copy element (Ctrl+C)', onclick: () => copyEl(el), html: icon('copy', 13) + ' Copy' }),
        state.clipboard ? h('button.btn.sm.primary', { style: { flex: '1' }, title: 'Paste copied element here (Ctrl+V)', onclick: () => pasteEl(el), html: icon('plus', 13) + ' Paste' }) : null,
        h('button.btn.sm', { style: { flex: '1' }, title: 'Duplicate element (D)', onclick: () => duplicateEl(el), html: icon('layers', 13) + ' Duplicate' }),
        h('button.btn.sm.danger', { style: { flex: '1' }, title: 'Remove element (Del)', onclick: () => deleteEl(el), html: icon('trash', 13) + ' Remove' })
      ]),
      h('div.qa', [
        qb('parent', 'Select outer container (↑)', () => el.parentElement && el.parentElement !== document.documentElement && select(el.parentElement)),
        kind !== 'icon' && kind !== 'image' ? qb('type', 'Edit text on page (T)', () => startInline(el)) : null,
        qb(isHiddenByMod(el) ? 'eye' : 'eyeOff', isHiddenByMod(el) ? 'Show (H)' : 'Hide (H)', () => toggleHide(el)),
        qb('up', 'Move before previous item', () => moveEl(el, -1)),
        qb('down', 'Move after next item', () => moveEl(el, 1)),
        qb('move', 'Move with mouse (M)', () => { toggleMoving(); renderPanel(); }, state.moving ? 'on' : ''),
        qb('reset', 'Reset all changes on this item', () => resetElement(el))
      ])
    ]);
  }

  function setScope(el, scope) {
    state.scope = scope;
    const mods = A.modsForElement(el).filter((m) => m.scope !== scope);
    if (mods.length) {
      commit(mods.map((m) => ({ kind: 'mod', id: m.id, before: U.clone(m), after: Object.assign(U.clone(m), { scope, path: location.pathname, updatedAt: Date.now() }) })), 'Change scope to ' + scope);
    }
    toast(scope === 'site' ? 'Changes to this element apply on every page of ' + location.host : 'Changes to this element apply only on ' + location.pathname, 'check');
    renderPanel();
  }

  // ---- Field controls ------------------------------------------------------------
  function toHex(color) {
    if (!color) return '#000000';
    if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    els.probe.style.color = ''; els.probe.style.color = color;
    els.probe.style.display = 'block';
    const c = getComputedStyle(els.probe).color;
    els.probe.style.display = 'none';
    const m = c.match(/rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/);
    if (!m) return '#000000';
    return '#' + [m[1], m[2], m[3]].map((x) => ('0' + Math.round(+x).toString(16)).slice(-2)).join('');
  }

  function fieldRow(el, prop, label, ctl) {
    const { mod } = curStyle(el, prop);
    return h('div.field' + (mod ? '.mod' : ''), { 'data-prop': prop }, [
      h('label', { title: prop }, label),
      h('div.ctl', ctl),
      h('button.clr', { title: 'Reset to original', html: icon('reset', 13), onclick: () => { setStyle(el, prop, '', false); renderPanel(); } })
    ]);
  }

  function markField(prop, on) {
    const f = root.querySelector('.field[data-prop="' + prop + '"]');
    if (f) f.classList.toggle('mod', on);
  }

  function liveSet(el, prop, v) { setStyle(el, prop, v); markField(prop, !!String(v).trim()); }

  function stepValue(input, e, onChange) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
    const m = String(input.value).match(/^(-?[\d.]+)([a-z%]*)$/i);
    if (!m) return false;
    const step = e.shiftKey ? 10 : (e.altKey ? 0.1 : 1);
    const n = parseFloat(m[1]) + (e.key === 'ArrowUp' ? step : -step);
    input.value = (Math.round(n * 100) / 100) + (m[2] || 'px');
    onChange(input.value);
    return true;
  }

  function textField(el, prop, label, opts) {
    opts = opts || {};
    const cur = curStyle(el, prop).value;
    const commitV = U.debounce((v) => liveSet(el, prop, v), 220);
    const inp = h('input.inp' + (opts.mono !== false ? '.mono' : ''), {
      value: cur, placeholder: opts.placeholder || '', spellcheck: 'false',
      list: opts.list || null,
      oninput: (e) => commitV(e.target.value),
      onchange: () => commitV.flush(),
      keydown: (e) => { if (e.key === 'Enter') { commitV.flush(); return true; } return stepValue(inp, e, (v) => liveSet(el, prop, v)); }
    });
    return fieldRow(el, prop, label, [inp]);
  }

  function colorField(el, prop, label) {
    const cur = curStyle(el, prop).value;
    const swatchFill = h('i', { style: { background: cur } });
    const txt = h('input.inp.mono', { value: cur, spellcheck: 'false' });
    const commitV = U.debounce((v) => { liveSet(el, prop, v); swatchFill.style.background = v; }, 200);
    const picker = h('input', { type: 'color', value: toHex(cur), oninput: (e) => { txt.value = e.target.value; swatchFill.style.background = e.target.value; liveSet(el, prop, e.target.value); } });
    txt.addEventListener('input', () => commitV(txt.value));
    txt.addEventListener('change', () => commitV.flush());
    return fieldRow(el, prop, label, [h('label.swatch', [swatchFill, picker]), txt]);
  }

  function selectField(el, prop, label, options) {
    const cur = curStyle(el, prop);
    const opts = [['', cur.mod ? '— original —' : '(' + (cur.value || 'default') + ')']].concat(options.map((o) => Array.isArray(o) ? o : [o, o]));
    const s = h('select.sel', { onchange: (e) => { liveSet(el, prop, e.target.value); } }, opts.map((o) => h('option', { value: o[0] }, o[1])));
    s.value = cur.mod ? cur.mod.data.value : '';
    if (cur.mod && s.value !== cur.mod.data.value) { s.appendChild(h('option', { value: cur.mod.data.value }, cur.mod.data.value)); s.value = cur.mod.data.value; }
    return fieldRow(el, prop, label, [s]);
  }

  function rangeField(el, prop, label, min, max, step, unit) {
    const cur = curStyle(el, prop).value;
    const num = parseFloat(cur);
    const val = isNaN(num) ? (prop === 'opacity' ? 1 : 0) : num;
    const out = h('span.rangeval', String(val) + (unit || ''));
    const r = h('input.range', { type: 'range', min, max, step, value: val, oninput: (e) => { out.textContent = e.target.value + (unit || ''); liveSet(el, prop, e.target.value + (unit || '')); } });
    return fieldRow(el, prop, label, [r, out]);
  }

  function segField(el, prop, label, options) {
    const cur = curStyle(el, prop);
    const seg = h('div.seg');
    options.forEach((o) => {
      const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      seg.appendChild(h('button' + (cur.value === v ? '.on' : ''), { onclick: () => { liveSet(el, prop, v); renderPanel(); } }, l));
    });
    return fieldRow(el, prop, label, [seg]);
  }

  function boxModel(el) {
    const mk = (prop, cls) => {
      const cur = curStyle(el, prop);
      const inp = h('input.bm.' + cls + (cur.mod ? '.mod' : ''), {
        value: cur.value.replace(/px$/, ''), title: prop, spellcheck: 'false',
        onchange: (e) => { let v = e.target.value.trim(); if (/^-?[\d.]+$/.test(v)) v += 'px'; setStyle(el, prop, v, false); inp.classList.toggle('mod', !!v); },
        keydown: (e) => {
          if (e.key === 'Enter') { inp.dispatchEvent(new Event('change')); return true; }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const n = (parseFloat(inp.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
            inp.value = String(n); setStyle(el, prop, n + 'px'); inp.classList.add('mod'); return true;
          }
          return false;
        }
      });
      return inp;
    };
    const r = el.getBoundingClientRect();
    return h('div.box', [
      h('span.lbl', 'margin'),
      mk('margin-top', 't'), mk('margin-right', 'r'), mk('margin-bottom', 'b'), mk('margin-left', 'l'),
      h('div.box.pad', [
        h('span.lbl', 'padding'),
        mk('padding-top', 't'), mk('padding-right', 'r'), mk('padding-bottom', 'b'), mk('padding-left', 'l'),
        h('div.core.mono', Math.round(r.width) + ' × ' + Math.round(r.height))
      ])
    ]);
  }

  const FONTS = ['inherit', 'system-ui, sans-serif', 'Inter, sans-serif', 'Arial, sans-serif', 'Helvetica, Arial, sans-serif', 'Georgia, serif', '"Times New Roman", serif', 'Verdana, sans-serif',
    'Tahoma, sans-serif', '"Trebuchet MS", sans-serif', '"Segoe UI", sans-serif', 'Roboto, sans-serif', '"Courier New", monospace', 'ui-monospace, monospace', 'cursive', 'fantasy'];
  const SHADOWS = [['none', 'None'], ['0 1px 2px rgba(0,0,0,.08)', 'Subtle'], ['0 4px 12px rgba(0,0,0,.12)', 'Medium'], ['0 12px 32px rgba(0,0,0,.18)', 'Large'], ['0 24px 60px rgba(0,0,0,.28)', 'Huge'], ['inset 0 2px 6px rgba(0,0,0,.18)', 'Inset'], ['0 0 0 3px rgba(124,92,255,.5)', 'Glow ring']];
  const GRADIENTS = ['linear-gradient(135deg,#7c5cff,#5b8cff)', 'linear-gradient(135deg,#ff6a88,#ff99ac)', 'linear-gradient(135deg,#43e97b,#38f9d7)', 'linear-gradient(135deg,#f6d365,#fda085)', 'linear-gradient(135deg,#232526,#414345)', 'linear-gradient(180deg,#ffffff,#eef1f7)'];

  function sech(t) { return h('div.sech', t); }

  const SWATCHES = [
    ['transparent', 'Transparent'], ['#ffffff', 'White'], ['#f3f4f6', 'Light Gray'], ['#9ca3af', 'Gray'],
    ['#1f2937', 'Charcoal'], ['#000000', 'Black'], ['#7c5cff', 'Purple'], ['#2563eb', 'Blue'],
    ['#0ea5e9', 'Sky'], ['#10b981', 'Green'], ['#f59e0b', 'Amber'], ['#ef4444', 'Red'], ['#ec4899', 'Pink']
  ];
  const FRIENDLY_FONTS = [
    ['Modern Sans', 'Inter, system-ui, -apple-system, sans-serif'],
    ['Clean Sans', 'Helvetica, Arial, sans-serif'],
    ['Editorial Serif', 'Georgia, "Times New Roman", serif'],
    ['Rounded', '"Trebuchet MS", "Segoe UI", sans-serif'],
    ['Classic', 'Verdana, Geneva, sans-serif'],
    ['Monospace', '"JetBrains Mono", ui-monospace, monospace']
  ];
  const BTN_PRESETS = [
    ['Primary', { 'background-color': '#7c5cff', color: '#ffffff', 'border-radius': '10px', padding: '10px 20px', 'border-width': '0px', 'font-weight': '600' }],
    ['Pill', { 'background-color': '#2563eb', color: '#ffffff', 'border-radius': '999px', padding: '10px 24px', 'border-width': '0px', 'font-weight': '600' }],
    ['Dark', { 'background-color': '#111827', color: '#ffffff', 'border-radius': '10px', padding: '10px 20px', 'border-width': '0px', 'font-weight': '600' }],
    ['Outline', { 'background-color': 'transparent', color: '#111827', 'border-radius': '10px', padding: '10px 20px', 'border-width': '2px', 'border-style': 'solid', 'border-color': '#111827', 'font-weight': '600' }],
    ['Soft', { 'background-color': '#ede9fe', color: '#5b21b6', 'border-radius': '10px', padding: '10px 20px', 'border-width': '0px', 'font-weight': '600' }],
    ['Success', { 'background-color': '#10b981', color: '#ffffff', 'border-radius': '10px', padding: '10px 20px', 'border-width': '0px', 'font-weight': '600' }],
    ['Danger', { 'background-color': '#ef4444', color: '#ffffff', 'border-radius': '10px', padding: '10px 20px', 'border-width': '0px', 'font-weight': '600' }],
    ['Gradient', { 'background-image': 'linear-gradient(135deg,#7c5cff,#5b8cff)', color: '#ffffff', 'border-radius': '999px', padding: '10px 24px', 'border-width': '0px', 'font-weight': '600' }]
  ];
  const CARD_PRESETS = [
    ['Clean Card', { 'background-color': '#ffffff', color: '#111827', 'border-radius': '16px', padding: '20px', 'box-shadow': '0 10px 30px rgba(0,0,0,.10)', 'border-width': '1px', 'border-style': 'solid', 'border-color': '#e5e7eb' }],
    ['Dark Card', { 'background-color': '#18181b', color: '#f4f4f5', 'border-radius': '16px', padding: '20px', 'box-shadow': '0 12px 32px rgba(0,0,0,.35)', 'border-width': '1px', 'border-style': 'solid', 'border-color': '#27272a' }],
    ['Glass', { 'background-color': 'rgba(255,255,255,0.72)', 'backdrop-filter': 'blur(12px)', 'border-radius': '16px', padding: '20px', 'border-width': '1px', 'border-style': 'solid', 'border-color': 'rgba(255,255,255,0.4)' }],
    ['Highlight', { 'background-color': '#eef2ff', color: '#1e1b4b', 'border-radius': '14px', padding: '18px', 'border-width': '1px', 'border-style': 'solid', 'border-color': '#c7d2fe' }]
  ];

  function applyPresetStyles(el, styles, name) {
    const changes = Object.keys(styles).map((prop) => buildChange(el, 'style', prop, { prop, value: styles[prop] }, prop + ': ' + styles[prop]));
    commit(changes, 'Apply "' + name + '" style');
    renderPanel();
  }

  function accordion(id, title, ic, hasMods, contentNodes) {
    const isOpen = !!state.openAcc[id];
    const body = h('div.acc-b', contentNodes);
    const wrap = h('div.acc' + (isOpen ? '.open' : ''), [
      h('button.acc-h', { onclick: () => { state.openAcc[id] = !state.openAcc[id]; wrap.classList.toggle('open', state.openAcc[id]); } }, [
        h('span.acc-ic', { html: icon(ic, 15) }),
        h('span.acc-t', title),
        hasMods ? h('span.acc-dot', { title: 'Customized' }) : null,
        h('span.acc-ch', { html: icon('right', 14) })
      ]),
      body
    ]);
    return wrap;
  }

  function visualSlider(el, prop, label, min, max, step, unit, opts) {
    opts = opts || {};
    const cur = curStyle(el, prop);
    const raw = parseFloat(cur.value);
    const fallback = opts.fallback != null ? opts.fallback : (prop === 'opacity' ? 1 : 0);
    const val = isNaN(raw) ? fallback : raw;
    const fmt = (v) => opts.format ? opts.format(v) : (Math.round(v * 100) / 100) + (unit || '');
    const badge = h('span.vval', fmt(val));
    const rng = h('input', {
      type: 'range', min, max, step, value: Math.max(min, Math.min(max, val)),
      oninput: (e) => {
        const v = parseFloat(e.target.value);
        badge.textContent = fmt(v);
        const cssVal = opts.toCss ? opts.toCss(v) : (v + (unit || ''));
        if (opts.onSet) opts.onSet(cssVal, v);
        else setStyle(el, prop, cssVal);
      }
    });
    const rst = cur.mod ? h('button.vrst', { title: 'Reset', onclick: () => { setStyle(el, prop, '', false); renderPanel(); } }, 'Reset') : null;
    return h('div.vrow', [
      h('div.vlbl', [h('span', label), h('span', [badge, rst])]),
      h('div.slider-row', [rng])
    ]);
  }

  function visualColor(el, label, currentVal, isMod, onPick, onReset) {
    const hex = toHex(currentVal);
    const picker = h('input', { type: 'color', value: hex, oninput: (e) => onPick(e.target.value) });
    const row = h('div.palette', SWATCHES.map((s) => {
      const isTrans = s[0] === 'transparent';
      const active = isTrans ? (currentVal === 'transparent' || currentVal === 'rgba(0, 0, 0, 0)') : (hex === s[0]);
      return h('button.cswatch' + (isTrans ? '.trans' : '') + (active ? '.on' : ''), {
        title: s[1],
        style: isTrans ? null : { background: s[0] },
        onclick: () => { onPick(s[0]); renderPanel(); }
      });
    }).concat([
      h('label.cpick', { title: 'Pick any custom color' }, [h('span', { html: icon('plus', 12) }), picker])
    ]));
    return h('div.vrow', [
      h('div.vlbl', [h('span', label), h('span', [
        h('span.vval', currentVal === 'transparent' ? 'None' : hex.toUpperCase()),
        isMod ? h('button.vrst', { onclick: () => { onReset(); renderPanel(); } }, 'Reset') : null
      ])]),
      row
    ]);
  }

  function visualPills(label, options, activeVal, onPick) {
    return h('div.vrow', [
      label ? h('div.vlbl', [h('span', label)]) : null,
      h('div.pills', options.map((o) => {
        const val = Array.isArray(o) ? o[0] : o, text = Array.isArray(o) ? o[1] : o;
        return h('button.pillbtn' + (activeVal === val ? '.on' : ''), { onclick: () => onPick(val) }, text);
      }))
    ]);
  }

  function renderIconStudio(el) {
    const lib = PE.iconLib ? PE.iconLib.list : [];
    const curIconMod = findMod(el, 'icon');
    const curColorMod = findMod(el, 'iconColor');
    const curColor = curColorMod ? curColorMod.data.color : getComputedStyle(el).color;
    const curStroke = curIconMod ? String(curIconMod.data.strokeWidth || '2') : '2';

    const grid = h('div.icgrid');
    const fillGrid = (q) => {
      grid.textContent = '';
      const ql = String(q || '').toLowerCase().trim();
      const items = ql ? lib.filter((x) => x.name.toLowerCase().includes(ql) || x.tags.includes(ql)) : lib;
      if (!items.length) { grid.appendChild(h('div.hint', { style: { gridColumn: '1 / -1', textAlign: 'center' } }, 'No icons match "' + q + '"')); return; }
      items.forEach((item) => {
        const isOn = curIconMod && curIconMod.data.iconId === item.id;
        grid.appendChild(h('button.icpick' + (isOn ? '.on' : ''), {
          title: item.name,
          html: PE.iconLib.toSvgMarkup(item, 20),
          onclick: () => {
            upsert(el, 'icon', '', { iconId: item.id, body: item.body, strokeWidth: curStroke }, 'Change icon to ' + item.name);
            toast('Icon changed to ' + item.name, 'check', 'ok');
            renderPanel();
          }
        }));
      });
    };
    fillGrid(state.iconSearch);

    const search = h('input.inp', {
      placeholder: 'Search icons (cart, heart, arrow, star…)',
      value: state.iconSearch,
      oninput: (e) => { state.iconSearch = e.target.value; fillGrid(e.target.value); }
    });

    const curW = Math.round(el.getBoundingClientRect().width) || 24;
    const sizeSlider = visualSlider(el, 'width', 'Icon size', 12, 128, 2, 'px', {
      fallback: curW,
      onSet: (cssVal) => {
        commit([
          buildChange(el, 'style', 'width', { prop: 'width', value: cssVal }, 'Icon width ' + cssVal),
          buildChange(el, 'style', 'height', { prop: 'height', value: cssVal }, 'Icon height ' + cssVal),
          buildChange(el, 'style', 'font-size', { prop: 'font-size', value: cssVal }, 'Icon size ' + cssVal)
        ], 'Resize icon', { coalesce: 'iconsize|' + S.describe(el).key });
      }
    });

    const colorPicker = visualColor(el, 'Icon color', curColor, !!curColorMod,
      (c) => upsert(el, 'iconColor', '', { color: c }, 'Icon color ' + c, { coalesce: 'iconcolor|' + S.describe(el).key }),
      () => { if (curColorMod) removeMods([curColorMod], 'Reset icon color'); }
    );

    const strokePills = curIconMod ? visualPills('Line thickness', [['1.5', 'Thin'], ['2', 'Normal'], ['2.75', 'Bold']], curStroke, (w) => {
      upsert(el, 'icon', '', Object.assign({}, curIconMod.data, { strokeWidth: w }), 'Icon thickness');
      renderPanel();
    }) : null;

    const curRot = curStyle(el, 'rotate').value || '0deg';
    const rotPills = visualPills('Rotation', [['0deg', '0°'], ['90deg', '90°'], ['180deg', '180°'], ['270deg', '270°']], curRot, (v) => {
      setStyle(el, 'rotate', v === '0deg' ? '' : v, false); renderPanel();
    });

    const badgePresets = h('div.vrow', [
      h('div.vlbl', [h('span', 'Icon badge style')]),
      h('div.presets', [
        ['Plain', { 'background-color': 'transparent', padding: '0px', 'border-radius': '0px', 'box-shadow': 'none' }],
        ['Circle Badge', { 'background-color': '#ede9fe', padding: '8px', 'border-radius': '999px', 'box-shadow': 'none' }],
        ['Rounded Box', { 'background-color': '#f3f4f6', padding: '8px', 'border-radius': '10px', 'box-shadow': '0 2px 6px rgba(0,0,0,.08)' }],
        ['Dark Badge', { 'background-color': '#18181b', padding: '8px', 'border-radius': '10px', 'box-shadow': '0 4px 12px rgba(0,0,0,.25)' }]
      ].map((p) => h('button.preset', { onclick: () => applyPresetStyles(el, p[1], p[0]) }, p[0])))
    ]);

    return [
      h('div.vrow', [h('div.vlbl', [h('span', 'Swap icon'), curIconMod ? h('button.vrst', { onclick: () => { removeMods([curIconMod], 'Restore original icon'); renderPanel(); } }, 'Restore original') : null]), search, grid]),
      colorPicker,
      sizeSlider,
      strokePills,
      rotPills,
      badgePresets
    ];
  }

  function renderVisualImageSection(el) {
    const im = findMod(el, 'image');
    const inp = h('input.inp', { value: im ? im.data.src : (el.getAttribute('src') || ''), placeholder: 'Paste any image link (https://…)', spellcheck: 'false' });
    const apply = (v) => {
      v = String(v || '').trim();
      if (!v) { if (im) removeMods([im], 'Restore image'); renderPanel(); return; }
      if (!U.isSafeUrl(v)) { toast('That image URL is not allowed.', 'alert', 'err'); return; }
      upsert(el, 'image', '', { src: v }, 'Replace image');
      renderPanel();
    };
    inp.__peKeydown = (e) => { if (e.key === 'Enter') { apply(inp.value); return true; } return false; };
    const curFit = curStyle(el, 'object-fit').value;
    const curRad = curStyle(el, 'border-radius').value;
    return [
      h('img.imgprev', { src: el.currentSrc || el.src, alt: '' }),
      h('div.btnrow', [
        h('button.btn.sm.primary', { style: { flex: '1' }, onclick: () => pickImage(apply), html: icon('upload', 14) + ' Upload Photo' }),
        im ? h('button.btn.sm.danger', { onclick: () => { removeMods([im], 'Restore image'); renderPanel(); }, html: icon('reset', 13) + ' Original' }) : null
      ]),
      h('div.vrow', [
        h('div.vlbl', [h('span', 'Or paste image URL')]),
        h('div', { style: { display: 'flex', gap: '6px' } }, [inp, h('button.btn.sm', { onclick: () => apply(inp.value) }, 'Apply')])
      ]),
      visualPills('Crop & Fit', [['cover', 'Fill'], ['contain', 'Fit'], ['fill', 'Stretch']], curFit, (v) => { setStyle(el, 'object-fit', v, false); renderPanel(); }),
      visualPills('Photo Shape', [['0px', 'Square'], ['10px', 'Rounded'], ['24px', 'Soft'], ['50%', 'Circle']], curRad, (v) => { setStyle(el, 'border-radius', v, false); renderPanel(); }),
      filterFields(el)
    ];
  }

  function renderVisualContentSection(el, kind) {
    if (kind === 'image') return renderVisualImageSection(el);
    const out = [];
    const contentMod = findMod(el, 'content');
    if (!VOID.has(el.tagName)) {
      if (el.children.length === 0) {
        const commitV = U.debounce((v) => { upsert(el, 'content', '', { text: v }, 'Edit text of ' + S.label(el), { coalesce: 'content|' + S.describe(el).key }); }, 280);
        out.push(h('div.vrow', [
          h('div.vlbl', [h('span', kind === 'button' ? 'Button label' : 'Text'), contentMod ? h('button.vrst', { onclick: () => { removeMods([contentMod], 'Restore text'); renderPanel(); } }, 'Restore') : null]),
          h('textarea.ta', { value: el.textContent, rows: kind === 'button' || kind === 'heading' ? 2 : 3, placeholder: 'Type text here…', oninput: (e) => commitV(e.target.value), onchange: () => commitV.flush() })
        ]));
      }
      out.push(h('div.btnrow', [
        h('button.btn.sm.primary', { style: { flex: '1' }, onclick: () => startInline(el), html: icon('type', 14) + ' Open Text Editor Popup' })
      ]));
    }
    const a = el.closest('a');
    if (a) {
      out.push(attrField(a, 'href', 'Link URL'));
      const isBlank = a.getAttribute('target') === '_blank';
      out.push(h('div.field', [h('label', 'Open in new tab'), h('div.ctl', [h('label.switch', [h('input', { type: 'checkbox', checked: isBlank, onchange: (e) => {
        if (e.target.checked) commit([buildChange(a, 'attr', 'target', { name: 'target', value: '_blank' }, 'Open link in new tab'), buildChange(a, 'attr', 'rel', { name: 'rel', value: 'noopener noreferrer' }, 'Set rel')], 'Open link in new tab');
        else setAttr(a, 'target', null);
      } }), h('span')])]), h('span')]));
    }
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) {
      out.push(attrField(el, 'placeholder', 'Placeholder'));
      out.push(attrField(el, 'value', 'Default value'));
    }
    return out;
  }

  function renderDesign() {
    const el = state.selected;
    if (!el || !el.isConnected) { els.pb.appendChild(emptySelection()); return; }
    const kind = detectKind(el);
    els.pb.appendChild(elementHeader(el));

    const hasMod = (props) => props.some((p) => !!findMod(el, 'style', p));

    // 1. Icon Studio (top card when an Icon is selected)
    if (kind === 'icon') {
      els.pb.appendChild(accordion('icon', 'Icon Studio', 'logo', !!(findMod(el, 'icon') || findMod(el, 'iconColor')), renderIconStudio(el)));
    } else {
      // 1b. Content / Photo / Link card
      const contentTitle = kind === 'image' ? 'Photo & Adjustments' : (kind === 'button' ? 'Button Text & Link' : (kind === 'link' ? 'Link & Text' : 'Text & Content'));
      const contentNodes = renderVisualContentSection(el, kind);
      if (contentNodes.length) {
        els.pb.appendChild(accordion('content', contentTitle, kind === 'image' ? 'image' : 'type', !!(findMod(el, 'content') || findMod(el, 'image')), contentNodes));
      }
    }

    // 2. One-Click Style Presets (for Buttons, Links, Sections/Cards)
    if (kind === 'button' || kind === 'link' || kind === 'section') {
      const list = kind === 'section' ? CARD_PRESETS : BTN_PRESETS;
      els.pb.appendChild(accordion('presets', kind === 'section' ? 'Card & Section Styles' : 'One-Click Button Styles', 'palette', false, [
        h('div.presets', list.map((p) => {
          const st = p[1];
          return h('button.preset', {
            style: { background: st['background-image'] || (st['background-color'] !== 'transparent' ? st['background-color'] : ''), color: st.color || '' },
            onclick: () => applyPresetStyles(el, st, p[0])
          }, p[0]);
        }))
      ]));
    }

    // 2.5 Position & Move with Mouse
    if (el !== document.body) {
      const posXY = parseTranslate(curStyle(el, 'translate').value);
      const movedMod = findMod(el, 'style', 'translate');
      const xBadge = h('span.vval', (posXY[0] >= 0 ? '+' : '') + posXY[0] + 'px');
      const yBadge = h('span.vval', (posXY[1] >= 0 ? '+' : '') + posXY[1] + 'px');
      const xSlider = h('input', {
        type: 'range', min: -600, max: 600, step: 1, value: Math.max(-600, Math.min(600, posXY[0])),
        oninput: (e) => { posXY[0] = parseInt(e.target.value, 10); xBadge.textContent = (posXY[0] >= 0 ? '+' : '') + posXY[0] + 'px'; setTranslateXY(el, posXY[0], posXY[1], true); }
      });
      const ySlider = h('input', {
        type: 'range', min: -600, max: 600, step: 1, value: Math.max(-600, Math.min(600, posXY[1])),
        oninput: (e) => { posXY[1] = parseInt(e.target.value, 10); yBadge.textContent = (posXY[1] >= 0 ? '+' : '') + posXY[1] + 'px'; setTranslateXY(el, posXY[0], posXY[1], true); }
      });
      const posNodes = [
        h('div.hint', 'Grab the purple Move handle or click-and-drag this element directly with your mouse to slide it anywhere. Hold Shift to snap by 10px.'),
        h('div.btnrow', [
          h('button.btn.sm' + (state.moving ? '.primary' : ''), { style: { flex: '1' }, onclick: () => { toggleMoving(); renderPanel(); }, html: icon('move', 14) + (state.moving ? ' Mouse Move On' : ' Move with Mouse') }),
          movedMod ? h('button.btn.sm.danger', { onclick: () => { setStyle(el, 'translate', '', false); renderPanel(); }, html: icon('reset', 13) + ' Reset' }) : null
        ]),
        h('div.vrow', [h('div.vlbl', [h('span', 'Horizontal (Left ↔ Right)'), xBadge]), h('div.slider-row', [xSlider])]),
        h('div.vrow', [h('div.vlbl', [h('span', 'Vertical (Up ↕ Down)'), yBadge]), h('div.slider-row', [ySlider])]),
        h('div.vrow', [
          h('div.vlbl', [h('span', 'Nudge slightly (5px)')]),
          h('div.pills', [
            h('button.pillbtn', { onclick: () => { nudge(el, -5, 0); renderPanel(); } }, '← Left'),
            h('button.pillbtn', { onclick: () => { nudge(el, 0, -5); renderPanel(); } }, '↑ Up'),
            h('button.pillbtn', { onclick: () => { nudge(el, 0, 5); renderPanel(); } }, '↓ Down'),
            h('button.pillbtn', { onclick: () => { nudge(el, 5, 0); renderPanel(); } }, '→ Right')
          ])
        ])
      ];
      els.pb.appendChild(accordion('position', 'Position & Move', 'move', !!movedMod, posNodes));
    }

    // 3. Colors & Background
    const colorNodes = [];
    if (kind !== 'image' && kind !== 'icon') {
      const cText = curStyle(el, 'color');
      colorNodes.push(visualColor(el, 'Text color', cText.value, !!cText.mod,
        (c) => setStyle(el, 'color', c), () => setStyle(el, 'color', '', false)));
    }
    const cBg = curStyle(el, 'background-color');
    colorNodes.push(visualColor(el, 'Background color', cBg.value, !!cBg.mod,
      (c) => setStyle(el, 'background-color', c), () => setStyle(el, 'background-color', '', false)));
    colorNodes.push(h('div.vrow', [
      h('div.vlbl', [h('span', 'Gradient background'), findMod(el, 'style', 'background-image') ? h('button.vrst', { onclick: () => { setStyle(el, 'background-image', '', false); renderPanel(); } }, 'Clear') : null]),
      h('div.chips', GRADIENTS.map((g) => h('button.chip', { title: 'Apply gradient', style: { width: '40px', height: '24px', background: g, padding: '0' }, onclick: () => { setStyle(el, 'background-image', g, false); renderPanel(); } })))
    ]));
    if (kind === 'section') colorNodes.push(bgImageField(el));
    els.pb.appendChild(accordion('colors', 'Colors & Background', 'palette', hasMod(['color', 'background-color', 'background-image']), colorNodes));

    // 4. Text Style (for elements with text)
    if (kind !== 'image' && kind !== 'icon') {
      const curFont = curStyle(el, 'font-family').value;
      const curWeight = curStyle(el, 'font-weight').value;
      const curAlign = curStyle(el, 'text-align').value;
      const isBold = parseInt(curWeight, 10) >= 600 || curWeight === 'bold';
      const isItalic = curStyle(el, 'font-style').value === 'italic';
      const isUnder = (curStyle(el, 'text-decoration').value || '').includes('underline');
      const isUpper = curStyle(el, 'text-transform').value === 'uppercase';

      const typoNodes = [
        visualSlider(el, 'font-size', 'Text size', 10, 96, 1, 'px', { fallback: parseFloat(getComputedStyle(el).fontSize) || 16 }),
        visualPills(null, [['12px', 'XS'], ['14px', 'S'], ['16px', 'M'], ['22px', 'L'], ['32px', 'XL'], ['48px', '2XL']], curStyle(el, 'font-size').value, (v) => { setStyle(el, 'font-size', v, false); renderPanel(); }),
        h('div.vrow', [
          h('div.vlbl', [h('span', 'Font'), findMod(el, 'style', 'font-family') ? h('button.vrst', { onclick: () => { setStyle(el, 'font-family', '', false); renderPanel(); } }, 'Reset') : null]),
          h('div.fontcards', FRIENDLY_FONTS.map((f) => h('button.fontcard' + (curFont === f[1] ? '.on' : ''), {
            style: { fontFamily: f[1] },
            onclick: () => { setStyle(el, 'font-family', f[1], false); renderPanel(); }
          }, [f[0], h('small', 'Aa Bb Cc')])))
        ]),
        visualPills('Weight', [['300', 'Light'], ['400', 'Regular'], ['600', 'Semi'], ['700', 'Bold'], ['900', 'Heavy']], String(curWeight), (v) => { setStyle(el, 'font-weight', v, false); renderPanel(); }),
        h('div.vrow', [
          h('div.vlbl', [h('span', 'Format')]),
          h('div.pills', [
            h('button.pillbtn' + (isBold ? '.on' : ''), { onclick: () => { setStyle(el, 'font-weight', isBold ? '400' : '700', false); renderPanel(); } }, 'Bold'),
            h('button.pillbtn' + (isItalic ? '.on' : ''), { onclick: () => { setStyle(el, 'font-style', isItalic ? 'normal' : 'italic', false); renderPanel(); } }, 'Italic'),
            h('button.pillbtn' + (isUnder ? '.on' : ''), { onclick: () => { setStyle(el, 'text-decoration', isUnder ? 'none' : 'underline', false); renderPanel(); } }, 'Underline'),
            h('button.pillbtn' + (isUpper ? '.on' : ''), { onclick: () => { setStyle(el, 'text-transform', isUpper ? 'none' : 'uppercase', false); renderPanel(); } }, 'CAPS')
          ])
        ]),
        visualPills('Alignment', [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']], curAlign, (v) => { setStyle(el, 'text-align', v, false); renderPanel(); }),
        visualSlider(el, 'line-height', 'Line spacing', 1, 2.5, 0.05, '', { fallback: 1.4 }),
        visualSlider(el, 'letter-spacing', 'Letter spacing', -2, 12, 0.5, 'px', { fallback: 0 })
      ];
      els.pb.appendChild(accordion('typo', 'Text Style', 'type', hasMod(['font-size', 'font-family', 'font-weight', 'text-align', 'line-height']), typoNodes));
    }

    // 5. Size & Spacing
    const padVal = parseFloat(getComputedStyle(el).paddingTop) || 0;
    const marVal = parseFloat(getComputedStyle(el).marginTop) || 0;
    const spacingNodes = [
      visualPills('Width', [['auto', 'Auto'], ['25%', '25%'], ['50%', '50%'], ['75%', '75%'], ['100%', 'Full']], curStyle(el, 'width').value, (v) => { setStyle(el, 'width', v, false); renderPanel(); }),
      visualSlider(el, 'padding', 'Inner spacing (all sides)', 0, 80, 2, 'px', { fallback: padVal }),
      h('div.btnrow', { style: { marginTop: '-4px' } }, [
        h('button.btn.sm', { onclick: () => { state.padSides = !state.padSides; renderPanel(); } }, state.padSides ? 'Hide individual sides' : 'Adjust each side…')
      ]),
      state.padSides ? h('div.subgrid', ['top', 'right', 'bottom', 'left'].map((s) => visualSlider(el, 'padding-' + s, s[0].toUpperCase() + s.slice(1), 0, 80, 2, 'px', { fallback: parseFloat(getComputedStyle(el)['padding-' + s]) || 0 }))) : null,
      visualSlider(el, 'margin', 'Outer spacing (all sides)', 0, 80, 2, 'px', { fallback: marVal }),
      h('div.btnrow', { style: { marginTop: '-4px' } }, [
        h('button.btn.sm', { onclick: () => { state.marSides = !state.marSides; renderPanel(); } }, state.marSides ? 'Hide individual sides' : 'Adjust each side…')
      ]),
      state.marSides ? h('div.subgrid', ['top', 'right', 'bottom', 'left'].map((s) => visualSlider(el, 'margin-' + s, s[0].toUpperCase() + s.slice(1), 0, 80, 2, 'px', { fallback: parseFloat(getComputedStyle(el)['margin-' + s]) || 0 }))) : null,
      kind === 'section' ? visualPills('Layout direction', [['row', 'Side by side'], ['column', 'Stacked']], curStyle(el, 'flex-direction').value, (v) => {
        commit([
          buildChange(el, 'style', 'display', { prop: 'display', value: 'flex' }, 'Layout: flex'),
          buildChange(el, 'style', 'flex-direction', { prop: 'flex-direction', value: v }, 'Direction: ' + v)
        ], 'Change layout direction');
        renderPanel();
      }) : null,
      kind === 'section' ? visualSlider(el, 'gap', 'Space between items', 0, 64, 2, 'px', { fallback: parseFloat(getComputedStyle(el).gap) || 0 }) : null
    ];
    els.pb.appendChild(accordion('spacing', 'Size & Spacing', 'move', hasMod(['width', 'padding', 'margin', 'padding-top', 'margin-top', 'gap']), spacingNodes));

    // 6. Shape, Border & Shadow
    const curRad = curStyle(el, 'border-radius').value;
    const curBw = parseFloat(curStyle(el, 'border-width').value) || 0;
    const curBs = curStyle(el, 'border-style').value;
    const curBc = curStyle(el, 'border-color');
    const curSh = curStyle(el, 'box-shadow').value;
    const shapeNodes = [
      visualPills('Corner roundness', [['0px', 'Sharp'], ['6px', 'Subtle'], ['12px', 'Rounded'], ['24px', 'Soft'], ['999px', 'Pill']], curRad, (v) => { setStyle(el, 'border-radius', v, false); renderPanel(); }),
      visualSlider(el, 'border-radius', 'Custom roundness', 0, 64, 1, 'px', { fallback: parseFloat(getComputedStyle(el).borderRadius) || 0 }),
      visualSlider(el, 'border-width', 'Border thickness', 0, 12, 1, 'px', {
        fallback: curBw,
        onSet: (v, n) => {
          const ch = [buildChange(el, 'style', 'border-width', { prop: 'border-width', value: v }, 'Border width ' + v)];
          if (n > 0 && (!curBs || curBs === 'none')) ch.push(buildChange(el, 'style', 'border-style', { prop: 'border-style', value: 'solid' }, 'Border style solid'));
          commit(ch, 'Border thickness', { coalesce: 'bw|' + S.describe(el).key });
        }
      }),
      visualPills('Border style', [['none', 'None'], ['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], curBs, (v) => { setStyle(el, 'border-style', v, false); renderPanel(); }),
      visualColor(el, 'Border color', curBc.value, !!curBc.mod, (c) => setStyle(el, 'border-color', c), () => setStyle(el, 'border-color', '', false)),
      visualPills('Shadow', [
        ['none', 'None'],
        ['0 2px 6px rgba(0,0,0,.08)', 'Soft'],
        ['0 8px 24px rgba(0,0,0,.14)', 'Medium'],
        ['0 18px 44px rgba(0,0,0,.24)', 'Elevated'],
        ['0 0 0 3px rgba(124,92,255,.45)', 'Glow']
      ], curSh, (v) => { setStyle(el, 'box-shadow', v, false); renderPanel(); }),
      visualSlider(el, 'opacity', 'Visibility / Opacity', 0, 1, 0.05, '', {
        fallback: parseFloat(getComputedStyle(el).opacity) || 1,
        format: (v) => Math.round(v * 100) + '%'
      })
    ];
    els.pb.appendChild(accordion('shape', 'Shape, Border & Shadow', 'layers', hasMod(['border-radius', 'border-width', 'border-color', 'box-shadow', 'opacity']), shapeNodes));
  }

  function bgImageField(el) {
    const cur = curStyle(el, 'background-image').value;
    const m = cur.match(/^url\(["']?(.*?)["']?\)$/);
    const inp = h('input.inp.mono', { value: m ? m[1] : cur, placeholder: 'https://… image URL or CSS gradient', spellcheck: 'false' });
    const apply = () => {
      let v = inp.value.trim();
      if (v && !/^(url\(|linear-gradient|radial-gradient|conic-gradient|repeating-|none$)/.test(v)) {
        if (!U.isSafeUrl(v)) { toast('That URL is not allowed.', 'alert', 'err'); return; }
        v = 'url("' + v.replace(/"/g, '%22') + '")';
      }
      setStyle(el, 'background-image', v, false); markField('background-image', !!v);
    };
    inp.addEventListener('change', apply);
    inp.__peKeydown = (e) => { if (e.key === 'Enter') { apply(); return true; } return false; };
    const up = h('button.iconbtn', { title: 'Upload image', html: icon('upload', 15), onclick: () => pickImage((url) => { inp.value = url; apply(); }) });
    return fieldRow(el, 'background-image', 'Image', [inp, up]);
  }

  function shadowField(el) {
    const cur = curStyle(el, 'box-shadow');
    const s = h('select.sel', { onchange: (e) => { if (e.target.value !== '__custom') { setStyle(el, 'box-shadow', e.target.value, false); renderPanel(); } } },
      [h('option', { value: '' }, cur.mod ? '— original —' : '(original)')].concat(SHADOWS.map((x) => h('option', { value: x[0] }, x[1]))).concat([h('option', { value: '__custom' }, 'Custom…')]));
    s.value = cur.mod ? (SHADOWS.some((x) => x[0] === cur.mod.data.value) ? cur.mod.data.value : '__custom') : '';
    const row = fieldRow(el, 'box-shadow', 'Box shadow', [s]);
    const wrap = h('div', [row]);
    const txt = textField(el, 'box-shadow', 'Custom shadow', { placeholder: '0 4px 12px rgba(0,0,0,.2)' });
    txt.removeAttribute('data-prop');
    wrap.appendChild(txt);
    return wrap;
  }

  function filterFields(el) {
    const cur = curStyle(el, 'filter');
    const parts = { blur: 0, brightness: 100, contrast: 100, grayscale: 0, saturate: 100, 'hue-rotate': 0 };
    const units = { blur: 'px', brightness: '%', contrast: '%', grayscale: '%', saturate: '%', 'hue-rotate': 'deg' };
    const ranges = { blur: [0, 20, 0.5], brightness: [0, 200, 1], contrast: [0, 200, 1], grayscale: [0, 100, 1], saturate: [0, 300, 1], 'hue-rotate': [0, 360, 1] };
    if (cur.mod) String(cur.mod.data.value).replace(/([a-z-]+)\(([-\d.]+)/g, (_, f, n) => { if (f in parts) parts[f] = parseFloat(n); return ''; });
    const build = () => Object.keys(parts).filter((k) => parts[k] !== ({ blur: 0, brightness: 100, contrast: 100, grayscale: 0, saturate: 100, 'hue-rotate': 0 })[k]).map((k) => k + '(' + parts[k] + units[k] + ')').join(' ');
    const wrap = h('div', [h('div.sech', 'Filters')]);
    Object.keys(parts).forEach((k) => {
      const out = h('span.rangeval', parts[k] + units[k]);
      const r = h('input.range', { type: 'range', min: ranges[k][0], max: ranges[k][1], step: ranges[k][2], value: parts[k], oninput: (e) => { parts[k] = parseFloat(e.target.value); out.textContent = parts[k] + units[k]; liveSet(el, 'filter', build()); } });
      wrap.appendChild(h('div.field' + (cur.mod ? '.mod' : ''), { 'data-prop': k === 'blur' ? 'filter' : null }, [h('label', k.replace('-', ' ')), h('div.ctl', [r, out]), h('span')]));
    });
    wrap.appendChild(h('div.btnrow', [h('button.btn.sm', { onclick: () => { setStyle(el, 'filter', '', false); renderPanel(); }, html: icon('reset', 13) + ' Reset filters' })]));
    return wrap;
  }

  function pickImage(cb) {
    els.file.value = '';
    els.file.onchange = () => {
      const f = els.file.files && els.file.files[0];
      if (!f) return;
      if (f.size > 3 * 1024 * 1024) { toast('Image is larger than 3 MB. Use an image URL instead to keep storage small.', 'alert', 'err'); return; }
      const rd = new FileReader();
      rd.onload = () => { cb(String(rd.result)); if (f.size > 500 * 1024) toast('Large image stored locally (' + Math.round(f.size / 1024) + ' KB).', 'image'); };
      rd.onerror = () => toast('Could not read that file.', 'alert', 'err');
      rd.readAsDataURL(f);
    };
    els.file.click();
  }

  function renderTextSection(el, add) {
    const contentMod = findMod(el, 'content');
    // Text content
    if (!VOID.has(el.tagName)) {
      add(sech('Content'));
      if (el.children.length === 0) {
        const commitV = U.debounce((v) => { upsert(el, 'content', '', { text: v }, 'Edit text of ' + S.label(el), { coalesce: 'content|' + S.describe(el).key }); }, 300);
        add(h('textarea.ta', { value: el.textContent, rows: 4, placeholder: '(empty)', oninput: (e) => commitV(e.target.value), onchange: () => commitV.flush() }));
      } else {
        add(h('div.hint', 'This element contains nested elements (' + el.children.length + '). Edit it inline on the page to keep its structure, or edit its HTML in the HTML tab.'));
      }
      add(h('div.btnrow', [
        h('button.btn.sm.primary', { onclick: () => startInline(el), html: icon('type', 14) + ' Edit on page' }),
        h('button.btn.sm', { onclick: () => openPanel('html'), html: icon('code', 14) + ' Edit HTML' }),
        contentMod ? h('button.btn.sm.danger', { onclick: () => { removeMods([contentMod], 'Restore original text'); renderPanel(); }, html: icon('reset', 13) + ' Restore original' }) : null
      ]));
    }
    // Images
    if (el.tagName === 'IMG') {
      const im = findMod(el, 'image');
      add(sech('Image'));
      add(h('img.imgprev', { src: el.currentSrc || el.src, alt: '' }));
      const inp = h('input.inp.mono', { value: im ? im.data.src : (el.getAttribute('src') || ''), placeholder: 'https://example.com/image.png', spellcheck: 'false' });
      const apply = (v) => {
        v = String(v || '').trim();
        if (!v) { if (im) removeMods([im], 'Restore image'); renderPanel(); return; }
        if (!U.isSafeUrl(v)) { toast('That image URL is not allowed.', 'alert', 'err'); return; }
        upsert(el, 'image', '', { src: v }, 'Replace image of ' + S.label(el));
        renderPanel();
      };
      inp.__peKeydown = (e) => { if (e.key === 'Enter') { apply(inp.value); return true; } return false; };
      add(h('div.field', [h('label', 'Image URL'), h('div.ctl', [inp]), h('span')]));
      add(h('div.btnrow', [
        h('button.btn.sm.primary', { onclick: () => apply(inp.value), html: icon('check', 14) + ' Apply URL' }),
        h('button.btn.sm', { onclick: () => pickImage(apply), html: icon('upload', 14) + ' Upload…' }),
        im ? h('button.btn.sm.danger', { onclick: () => { removeMods([im], 'Restore image'); renderPanel(); }, html: icon('reset', 13) + ' Original' }) : null
      ]));
      add(attrField(el, 'alt', 'Alt text'));
      add(textField(el, 'object-fit', 'Object fit', { placeholder: 'cover' }));
    }
    // Links
    const a = el.closest('a');
    if (a) {
      add(sech(a === el ? 'Link' : 'Parent link'));
      add(attrField(a, 'href', 'Destination URL'));
      const isBlank = a.getAttribute('target') === '_blank';
      add(h('div.field', [h('label', 'Open in new tab'), h('div.ctl', [h('label.switch', [h('input', { type: 'checkbox', checked: isBlank, onchange: (e) => {
        if (e.target.checked) { commit([buildChange(a, 'attr', 'target', { name: 'target', value: '_blank' }, 'Open link in new tab'), buildChange(a, 'attr', 'rel', { name: 'rel', value: 'noopener noreferrer' }, 'Set rel')], 'Open link in new tab'); }
        else setAttr(a, 'target', null);
      } }), h('span')])]), h('span')]));
      add(attrField(a, 'title', 'Tooltip'));
      if (a !== el) add(h('button.btn.sm', { onclick: () => select(a), html: icon('parent', 14) + ' Select the link element' }));
    }
    // Form fields
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) {
      add(sech('Form field'));
      add(attrField(el, 'placeholder', 'Placeholder'));
      add(attrField(el, 'value', 'Value'));
    }
    if (el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type))) {
      add(attrField(el, 'title', 'Tooltip'));
    }
    add(sech('Accessibility'));
    add(attrField(el, 'title', 'Title'));
    add(attrField(el, 'aria-label', 'ARIA label'));
  }

  function attrField(el, name, label) {
    const m = findMod(el, 'attr', name);
    const commitV = U.debounce((v) => setAttr(el, name, v), 350);
    const inp = h('input.inp' + (name === 'href' ? '.mono' : ''), { value: el.getAttribute(name) || '', placeholder: '(none)', spellcheck: 'false', oninput: (e) => commitV(e.target.value), onchange: () => commitV.flush() });
    inp.__peKeydown = (e) => { if (e.key === 'Enter') { commitV.flush(); return true; } return false; };
    return h('div.field' + (m ? '.mod' : ''), [h('label', { title: name }, label), h('div.ctl', [inp]),
      h('button.clr', { title: 'Restore original', html: icon('reset', 13), onclick: () => { if (m) { removeMods([m], 'Restore ' + name); renderPanel(); } } })]);
  }

  function renderAdvanced(el, add) {
    add(sech('Attributes'));
    const attrs = Array.from(el.attributes).filter((a) => !a.name.startsWith('data-pe-') && a.name !== 'style' && !(state.inline && a.name === 'contenteditable'));
    if (!attrs.length) add(h('div.hint', 'No attributes.'));
    attrs.forEach((a) => {
      const m = findMod(el, 'attr', a.name);
      const inp = h('input.inp.mono', { value: a.value, spellcheck: 'false' });
      const commitV = U.debounce((v) => setAttr(el, a.name, v), 400);
      inp.addEventListener('input', () => commitV(inp.value));
      inp.addEventListener('change', () => commitV.flush());
      add(h('div.attr', [h('div.name', { title: a.name, style: m ? { color: 'var(--accent)' } : null }, a.name), inp,
        h('button.iconbtn.danger', { title: 'Remove attribute', html: icon('trash', 14), onclick: () => { setAttr(el, a.name, null); renderPanel(); } })]));
    });
    const nName = h('input.inp.mono', { placeholder: 'name', spellcheck: 'false' });
    const nVal = h('input.inp.mono', { placeholder: 'value', spellcheck: 'false' });
    const addAttr = () => { if (!nName.value.trim()) return; setAttr(el, nName.value, nVal.value); renderPanel(); };
    nVal.__peKeydown = (e) => { if (e.key === 'Enter') { addAttr(); return true; } return false; };
    add(h('div.attr', [nName, nVal, h('button.iconbtn', { title: 'Add attribute', html: icon('plus', 15), onclick: addAttr })]));

    add(sech('Any CSS property'));
    const pName = h('input.inp.mono', { placeholder: 'property', spellcheck: 'false' });
    const pVal = h('input.inp.mono', { placeholder: 'value', spellcheck: 'false' });
    const addProp = () => { const p = pName.value.trim().toLowerCase(); if (!p) return; setStyle(el, p, pVal.value, false); renderPanel(); };
    pVal.__peKeydown = (e) => { if (e.key === 'Enter') { addProp(); return true; } return false; };
    add(h('div.attr', [pName, pVal, h('button.iconbtn', { title: 'Add property', html: icon('plus', 15), onclick: addProp })]));
    const styleMods = A.modsForElement(el).filter((m) => m.type === 'style');
    styleMods.forEach((m) => {
      const inp = h('input.inp.mono', { value: m.data.value, spellcheck: 'false' });
      inp.addEventListener('change', () => setStyle(el, m.data.prop, inp.value, false));
      add(h('div.attr', [h('div.name', { style: { color: 'var(--accent)' } }, m.data.prop), inp, h('button.iconbtn.danger', { title: 'Remove', html: icon('trash', 14), onclick: () => { removeMods([m], 'Reset ' + m.data.prop); renderPanel(); } })]));
    });

    add(sech('Identification'));
    const d = S.describe(el);
    add(h('div.hint', 'How this element is found again after a reload (in priority order). Stable IDs and attributes are preferred; a fingerprint of tag, classes, text and position is the fallback.'));
    add(h('div.src', [d.sel].concat(d.alts || []).join('\n')));
    add(h('div.btnrow', [
      h('button.btn.sm', { onclick: () => copy(S.bestSelector(el)), html: icon('copy', 14) + ' Copy selector' }),
      h('button.btn.sm', { onclick: () => { state.tab = 'css'; newCssRule(S.bestSelector(el) + ' {\n  \n}'); }, html: icon('plus', 14) + ' New CSS rule for this' }),
      h('button.btn.sm.danger', { onclick: () => resetElement(el), html: icon('reset', 13) + ' Reset element' })
    ]));
  }

  // ---- HTML tab -------------------------------------------------------------------
  function hl(html) {
    return U.escapeHTML(html)
      .replace(/(&lt;\/?)([a-z0-9-]+)/gi, '$1<span class="tg">$2</span>')
      .replace(/([a-z-:]+)=(&quot;.*?&quot;)/gi, '<span class="at">$1</span>=<span class="av">$2</span>');
  }

  function nodeRow(n, depth, isSel) {
    const cls = Array.from(n.classList || []).slice(0, 2);
    const own = Array.from(n.childNodes).filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join(' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    const hidden = isHiddenByMod(n);
    const row = h('div.node' + (isSel ? '.on' : '') + (hidden ? '.hidden' : ''), {
      style: { paddingLeft: (6 + depth * 14) + 'px' },
      onclick: () => select(n),
      onmouseenter: () => drawHover(n), onmouseleave: hideHover,
      title: hidden ? 'Hidden by you' : ''
    });
    row.innerHTML = U.toTrusted((n.children.length ? '▾ ' : '&nbsp;&nbsp;') + '&lt;<span class="tg">' + n.tagName.toLowerCase() + '</span>' +
      (n.id ? ' <span class="at">id</span>=<span class="av">"' + U.escapeHTML(n.id) + '"</span>' : '') +
      (cls.length ? ' <span class="at">class</span>=<span class="av">"' + U.escapeHTML(cls.join(' ')) + '"</span>' : '') + '&gt; ' +
      (own ? '<span class="tx">' + U.escapeHTML(own) + '</span>' : '') + (hidden ? ' <span class="tx">(hidden)</span>' : ''));
    return row;
  }

  function renderHTML() {
    const el = state.selected;
    if (!el || !el.isConnected) { els.pb.appendChild(emptySelection()); return; }
    els.pb.appendChild(elementHeader(el));
    // Breadcrumbs
    const chain = [];
    let n = el;
    while (n && n !== document.documentElement) { chain.unshift(n); n = n.parentElement; }
    els.pb.appendChild(h('div.crumbs', chain.slice(-7).map((c) => h('button.crumb' + (c === el ? '.on' : ''), { title: S.label(c), onclick: () => select(c), onmouseenter: () => drawHover(c), onmouseleave: hideHover }, S.label(c)))));
    // Tree: parent > siblings > selected > children
    const tree = h('div.tree');
    const parent = el.parentElement;
    if (parent && parent !== document.documentElement) {
      tree.appendChild(nodeRow(parent, 0, false));
      Array.from(parent.children).slice(0, 80).forEach((c) => {
        if (U.isOwnNode(c)) return;
        tree.appendChild(nodeRow(c, 1, c === el));
        if (c === el) Array.from(el.children).slice(0, 80).forEach((k) => tree.appendChild(nodeRow(k, 2, false)));
      });
    } else {
      tree.appendChild(nodeRow(el, 0, true));
      Array.from(el.children).slice(0, 80).forEach((k) => { if (!U.isOwnNode(k)) tree.appendChild(nodeRow(k, 1, false)); });
    }
    els.pb.appendChild(sech('Structure'));
    els.pb.appendChild(tree);
    els.pb.appendChild(h('div.btnrow', [
      h('button.btn.sm', { onclick: () => duplicateEl(el), html: icon('copy', 14) + ' Duplicate' }),
      h('button.btn.sm', { onclick: () => toggleHide(el), html: icon(isHiddenByMod(el) ? 'eye' : 'eyeOff', 14) + (isHiddenByMod(el) ? ' Show' : ' Hide') }),
      h('button.btn.sm', { onclick: () => moveEl(el, -1), html: icon('up', 14) + ' Up' }),
      h('button.btn.sm', { onclick: () => moveEl(el, 1), html: icon('down', 14) + ' Down' }),
      h('button.btn.sm.danger', { onclick: () => deleteEl(el), html: icon('trash', 14) + ' Delete' })
    ]));
    // Source
    els.pb.appendChild(sech('HTML source'));
    let outer = el.outerHTML.replace(/ data-pe-[a-z-]+(="[^"]*")?/g, '');
    const truncated = outer.length > 8000;
    if (truncated) outer = outer.slice(0, 8000) + '\n…';
    els.pb.appendChild(h('div.src', { html: hl(outer) }));
    // Inner HTML editing
    if (!VOID.has(el.tagName)) {
      els.pb.appendChild(sech('Edit inner HTML'));
      const ta = h('textarea.ta.code', { value: el.innerHTML.replace(/ data-pe-[a-z-]+(="[^"]*")?/g, ''), spellcheck: 'false', rows: 8 });
      ta.__peKeydown = (e) => tabKey(ta, e);
      const cm = findMod(el, 'content');
      els.pb.appendChild(ta);
      els.pb.appendChild(h('div.hint', 'Scripts, iframes, event handlers and javascript: links are stripped automatically.'));
      els.pb.appendChild(h('div.btnrow', [
        h('button.btn.sm.primary', { onclick: () => {
          if (ta.value.length > 500000) { toast('HTML is too large (> 500 KB).', 'alert', 'err'); return; }
          upsert(el, 'content', '', { html: U.sanitizeHTML(ta.value) }, 'Edit HTML of ' + S.label(el)); toast('HTML applied', 'check', 'ok'); renderPanel();
        }, html: icon('check', 14) + ' Apply HTML' }),
        cm ? h('button.btn.sm.danger', { onclick: () => { removeMods([cm], 'Restore original HTML'); renderPanel(); }, html: icon('reset', 13) + ' Restore original' }) : null
      ]));
    }
    // Insert
    els.pb.appendChild(sech('Add element'));
    const TPL = {
      p: '<p>New paragraph text</p>', h2: '<h2>New heading</h2>', button: '<button type="button">Button</button>',
      a: '<a href="https://example.com">New link</a>', img: '<img src="https://picsum.photos/400/200" alt="" style="max-width:100%">',
      div: '<div style="padding:16px;border-radius:12px;background:#f3f4f8;color:#111">New box</div>', hr: '<hr>', custom: ''
    };
    const tplSel = h('select.sel', Object.keys(TPL).map((k) => h('option', { value: k }, { p: 'Paragraph', h2: 'Heading', button: 'Button', a: 'Link', img: 'Image', div: 'Box', hr: 'Divider', custom: 'Custom HTML' }[k])));
    const posSel = h('select.sel', [['afterend', 'After this element'], ['beforebegin', 'Before this element'], ['afterbegin', 'Inside, at start'], ['beforeend', 'Inside, at end']].map((o) => h('option', { value: o[0] }, o[1])));
    const ta2 = h('textarea.ta.code', { value: TPL.p, rows: 3, spellcheck: 'false', style: { minHeight: '64px' } });
    ta2.__peKeydown = (e) => tabKey(ta2, e);
    tplSel.addEventListener('change', () => { ta2.value = TPL[tplSel.value]; });
    els.pb.appendChild(h('div.field', [h('label', 'Template'), h('div.ctl', [tplSel]), h('span')]));
    els.pb.appendChild(h('div.field', [h('label', 'Position'), h('div.ctl', [posSel]), h('span')]));
    els.pb.appendChild(ta2);
    els.pb.appendChild(h('div.btnrow', [h('button.btn.sm.primary', { onclick: () => insertHTML(el, ta2.value, posSel.value, 'Insert ' + tplSel.options[tplSel.selectedIndex].text.toLowerCase()), html: icon('plus', 14) + ' Insert element' })]));
  }

  function tabKey(ta, e) {
    if (e.key !== 'Tab') return false;
    const s = ta.selectionStart, en = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(en);
    ta.selectionStart = ta.selectionEnd = s + 2;
    ta.dispatchEvent(new Event('input'));
    return true;
  }

  // ---- CSS tab ---------------------------------------------------------------------
  function newCssRule(text) {
    const now = Date.now();
    const c = { id: U.uid('c'), name: 'Custom rule ' + (store.data.css.length + 1), css: text || '/* Write CSS here — it overrides the site. */\n', enabled: true, important: true, scope: store.settings.defaultScope || 'site', path: location.pathname, createdAt: now, updatedAt: now };
    commit([{ kind: 'css', id: c.id, before: null, after: c }], 'Add CSS rule');
    state.tab = 'css';
    state.focusCss = c.id;
    if (!state.panelOpen) openPanel('css'); else renderPanel();
  }

  function updateCss(c, patch, label, coalesce) {
    const after = Object.assign(U.clone(c), patch, { updatedAt: Date.now() });
    commit([{ kind: 'css', id: c.id, before: U.clone(c), after }], label, coalesce ? { coalesce: 'css|' + c.id } : null);
    return after;
  }

  function renderCSS() {
    const sel = state.selected && state.selected.isConnected ? S.bestSelector(state.selected) : null;
    els.pb.appendChild(h('div.hint', 'Custom CSS is applied on top of the site and saved automatically. Selectors, :hover and other pseudo-classes, @media queries and @supports all work. "Override site" adds !important to every declaration.'));
    els.pb.appendChild(h('div.btnrow', [
      h('button.btn.sm.primary', { onclick: () => newCssRule(sel ? sel + ' {\n  \n}' : null), html: icon('plus', 14) + (sel ? ' New rule for selection' : ' New rule') }),
      h('button.btn.sm', { onclick: () => newCssRule((sel || 'body') + ':hover {\n  \n}'), text: ':hover' }),
      h('button.btn.sm', { onclick: () => newCssRule('@media (max-width: 768px) {\n  ' + (sel || 'body') + ' {\n    \n  }\n}'), text: '@media mobile' }),
      h('button.btn.sm', { onclick: () => newCssRule('@media (prefers-color-scheme: dark) {\n  ' + (sel || 'body') + ' {\n    \n  }\n}'), text: '@media dark' })
    ]));
    const list = store.data.css;
    if (!list.length) {
      els.pb.appendChild(h('div.empty', [h('div.big', { html: icon('code', 26) }), h('h4', 'No custom CSS yet'), h('div', 'Create a rule to restyle anything on ' + location.host + '.')]));
      return;
    }
    list.forEach((c) => {
      const active = store.isActiveScope(c);
      const st = A.cssStatus(c.id);
      const status = h('span', st ? (st.ok ? h('span.ok', st.rules + ' rule' + (st.rules === 1 ? '' : 's') + ' active') : h('span.bad', st.error)) : h('span.muted', c.enabled === false ? 'Disabled' : (active ? '' : 'Not active on this page')));
      const ta = h('textarea.ta.code', { value: c.css, spellcheck: 'false', rows: Math.min(16, Math.max(5, c.css.split('\n').length + 1)) });
      let cur = c;
      const save = U.debounce(() => {
        cur = updateCss(cur, { css: ta.value }, 'Edit CSS "' + cur.name + '"', true);
        const s2 = A.cssStatus(cur.id);
        status.textContent = '';
        status.appendChild(s2 ? (s2.ok ? h('span.ok', s2.rules + ' rule' + (s2.rules === 1 ? '' : 's') + ' active') : h('span.bad', s2.error)) : h('span.muted', 'Saved'));
      }, 350);
      ta.addEventListener('input', save);
      ta.__peKeydown = (e) => tabKey(ta, e);
      const name = h('input.name', { value: c.name, onchange: (e) => { cur = updateCss(cur, { name: e.target.value || 'Untitled' }, 'Rename CSS rule'); } });
      const card = h('div.cssrule' + (c.enabled === false ? '.off' : ''), [
        h('div.top', [
          name,
          h('label.switch', { title: c.enabled === false ? 'Enable' : 'Disable' }, [h('input', { type: 'checkbox', checked: c.enabled !== false, onchange: (e) => { updateCss(cur, { enabled: e.target.checked }, (e.target.checked ? 'Enable' : 'Disable') + ' CSS rule'); renderPanel(); } }), h('span')]),
          h('button.iconbtn.danger', { title: 'Delete rule', html: icon('trash', 14), onclick: async () => {
            if (await confirmDialog('Delete CSS rule?', '"' + cur.name + '" will be removed from ' + location.host + '. You can undo this.', 'Delete')) {
              commit([{ kind: 'css', id: cur.id, before: U.clone(store.getCss(cur.id) || cur), after: null }], 'Delete CSS rule'); renderPanel();
            }
          } })
        ]),
        ta,
        h('div.foot', [
          h('label', [h('input', { type: 'checkbox', checked: c.important !== false, onchange: (e) => { cur = updateCss(cur, { important: e.target.checked }, 'Toggle !important'); } }), 'Override site (!important)']),
          h('div.seg', [
            h('button' + (c.scope !== 'page' ? '.on' : ''), { onclick: () => { updateCss(cur, { scope: 'site' }, 'CSS scope: site'); renderPanel(); } }, 'Whole site'),
            h('button' + (c.scope === 'page' ? '.on' : ''), { onclick: () => { updateCss(cur, { scope: 'page', path: location.pathname }, 'CSS scope: page'); renderPanel(); } }, 'This page')
          ]),
          status
        ])
      ]);
      els.pb.appendChild(card);
      if (state.focusCss === c.id) { state.focusCss = null; setTimeout(() => { ta.focus(); const i = ta.value.indexOf('\n  \n'); if (i >= 0) ta.selectionStart = ta.selectionEnd = i + 3; card.scrollIntoView({ block: 'nearest' }); }, 30); }
    });
  }

  // ---- Changes tab -----------------------------------------------------------------
  const TYPE_INFO = {
    style: ['palette', (m) => m.data.prop, (m) => m.data.value],
    content: ['type', () => 'Text / content', (m) => m.data.text != null ? m.data.text : String(m.data.html || '').replace(/<[^>]+>/g, ' ')],
    attr: ['link', (m) => 'Attribute ' + m.data.name, (m) => m.data.value == null ? '(removed)' : m.data.value],
    image: ['image', () => 'Image source', (m) => (m.data.src || '').slice(0, 120)],
    icon: ['logo', () => 'Icon', (m) => m.data.iconId || 'Custom icon'],
    iconColor: ['palette', () => 'Icon color', (m) => m.data.color || ''],
    hide: ['eyeOff', () => 'Hidden', () => 'display: none'],
    delete: ['trash', () => 'Deleted', () => 'Removed from view'],
    insert: ['plus', (m) => m.data.kind === 'duplicate' ? 'Duplicate' : 'Inserted element', (m) => String(m.data.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)],
    move: ['move', () => 'Moved', (m) => (m.data.position === 'beforebegin' ? 'before ' : 'after ') + (m.data.anchor && m.data.anchor.sel)]
  };

  function modRow(m) {
    const info = TYPE_INFO[m.type] || ['code', () => m.type, () => ''];
    const err = m.enabled !== false && store.isActiveScope(m) ? A.errorFor(m.id) : '';
    const inactive = !store.isActiveScope(m);
    return h('div.item' + (m.enabled === false ? '.off' : '') + (err ? '.bad' : ''), [
      h('div.ticon', { html: icon(info[0], 14) }),
      h('div.main', [
        h('div.t1', [info[1](m), m.scope === 'page' ? h('span.muted', { style: { fontWeight: 400 } }, ' · ' + m.path) : null]),
        h('div.t2.mono', { title: String(info[2](m)) }, String(info[2](m)).slice(0, 140)),
        err ? h('div.err', [h('span', { html: icon('alert', 12) }), err]) : null,
        inactive ? h('div.t2', 'Applies only on ' + m.path) : null
      ]),
      h('button.iconbtn', { title: 'Locate element', html: icon('locate', 14), onclick: () => locateMod(m) }),
      (m.type === 'style' || m.type === 'attr' || m.type === 'content' || m.type === 'image') ? h('button.iconbtn', { title: 'Edit value', html: icon('type', 14), onclick: () => editModValue(m) }) : null,
      h('label.switch', { title: m.enabled === false ? 'Enable' : 'Disable' }, [h('input', { type: 'checkbox', checked: m.enabled !== false, onchange: (e) => {
        commit([{ kind: 'mod', id: m.id, before: U.clone(m), after: Object.assign(U.clone(m), { enabled: e.target.checked, updatedAt: Date.now() }) }], (e.target.checked ? 'Enable ' : 'Disable ') + (m.label || m.type));
        renderPanel();
      } }), h('span')]),
      h('button.iconbtn.danger', { title: 'Delete this change', html: icon('trash', 14), onclick: () => { removeMods([m], 'Delete change: ' + (m.label || m.type)); renderPanel(); } })
    ]);
  }

  function locateMod(m) {
    const el = A.nodeFor(m.id) || S.resolve(m.target, { force: true });
    if (!el) { toast(A.errorFor(m.id) || 'The element for this change was not found on this page.', 'alert', 'err'); return; }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    state.tab = 'design';
    select(el);
    if (isHiddenByMod(el)) toast('This element is hidden — use the eye button to show it.', 'eyeOff');
  }

  async function editModValue(m) {
    const cur = m.type === 'style' ? m.data.value : m.type === 'attr' ? (m.data.value || '') : m.type === 'image' ? m.data.src : (m.data.text != null ? m.data.text : m.data.html);
    const v = await promptDialog('Edit change', (TYPE_INFO[m.type][1])(m), cur, m.type === 'content');
    if (v == null) return;
    const data = U.clone(m.data);
    if (m.type === 'style') data.value = v;
    else if (m.type === 'attr') { if (!U.isSafeAttribute(m.data.name, v)) { toast('That value is not allowed.', 'alert', 'err'); return; } data.value = v; }
    else if (m.type === 'image') { if (!U.isSafeUrl(v)) { toast('That URL is not allowed.', 'alert', 'err'); return; } data.src = v; }
    else if (m.data.text != null) data.text = v; else data.html = U.sanitizeHTML(v);
    commit([{ kind: 'mod', id: m.id, before: U.clone(m), after: Object.assign(U.clone(m), { data, updatedAt: Date.now() }) }], 'Edit ' + (m.label || m.type));
    renderPanel();
  }

  function renderChanges() {
    const pb = els.pb;
    const siteOn = store.data.enabled;
    pb.appendChild(h('div.item', [
      h('div.main', [h('div.t1', location.host || store.origin), h('div.t2', store.data.mods.length + ' element changes · ' + store.data.css.length + ' CSS rules saved for this site')]),
      h('label.switch', { title: 'Apply modifications on this site' }, [h('input', { type: 'checkbox', checked: siteOn, onchange: (e) => setSiteEnabled(e.target.checked) }), h('span')])
    ]));
    pb.appendChild(h('div.btnrow', [
      h('button.btn.sm', { onclick: openDashboard, html: icon('grid', 14) + ' Dashboard' }),
      h('button.btn.sm', { onclick: () => setPreview(!A.preview), html: icon('eye', 14) + (A.preview ? ' Exit preview' : ' Preview original') }),
      h('button.btn.sm.danger', { onclick: resetSite, html: icon('reset', 13) + ' Reset site' })
    ]));
    const unresolved = A.unresolvedList();
    if (unresolved.length) pb.appendChild(h('div.banner.err', [h('span', { html: icon('alert', 15) }), h('div', unresolved.length + ' change' + (unresolved.length > 1 ? 's' : '') + ' could not be applied because the element was not found. The site may load it later or may have changed its layout. You can delete or disable these below.')]));

    // Filters
    const search = h('input.inp', { placeholder: 'Filter changes…', value: state.changesQuery, oninput: U.debounce((e) => { state.changesQuery = e.target.value; renderPanel(); }, 250) });
    pb.appendChild(h('div', { style: { display: 'flex', gap: '6px', margin: '10px 0' } }, [
      h('div.seg', [
        h('button' + (state.changesFilter === 'page' ? '.on' : ''), { onclick: () => { state.changesFilter = 'page'; renderPanel(); } }, 'This page'),
        h('button' + (state.changesFilter === 'all' ? '.on' : ''), { onclick: () => { state.changesFilter = 'all'; renderPanel(); } }, 'Whole site')
      ]), search
    ]));
    const q = state.changesQuery.toLowerCase();
    let mods = store.data.mods.filter((m) => state.changesFilter === 'all' || store.isActiveScope(m));
    if (q) mods = mods.filter((m) => JSON.stringify([m.label, m.data, m.target.sel]).toLowerCase().indexOf(q) !== -1);
    if (!mods.length) pb.appendChild(h('div.empty', [h('div.big', { html: icon('layers', 26) }), h('h4', 'No changes yet'), h('div', 'Everything you edit is listed here and saved automatically.')]));
    // Group by element
    const groups = new Map();
    mods.forEach((m) => { const k = m.target.key; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); });
    groups.forEach((list) => {
      const first = list[0];
      const g = h('div.group', [
        h('div.grouph', { title: first.target.sel, onclick: () => locateMod(first) }, [h('span', { html: icon('locate', 12) }), first.target.sel]),
        h('div.list', list.map(modRow))
      ]);
      pb.appendChild(g);
    });

    // Tools
    pb.appendChild(sech('Find elements'));
    const fq = h('input.inp', { placeholder: 'CSS selector or text…' });
    const results = h('div.list');
    const runFind = () => {
      results.textContent = '';
      const val = fq.value.trim();
      if (!val) return;
      let found = [];
      try { found = Array.from(document.querySelectorAll(val)).filter((x) => !U.isOwnNode(x)); } catch (e) { found = []; }
      if (!found.length) {
        const lower = val.toLowerCase();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const seen = new Set();
        while (walker.nextNode() && found.length < 60) {
          const t = walker.currentNode, p = t.parentElement;
          if (!p || seen.has(p) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) || U.isOwnNode(p)) continue;
          if (t.nodeValue.toLowerCase().indexOf(lower) !== -1) { seen.add(p); found.push(p); }
        }
      }
      if (!found.length) { results.appendChild(h('div.hint', 'No matching elements.')); return; }
      results.appendChild(h('div.hint', found.length + ' match' + (found.length > 1 ? 'es' : '') + (found.length > 50 ? ' (showing 50)' : '')));
      found.slice(0, 50).forEach((x) => results.appendChild(h('div.item', { style: { cursor: 'pointer' }, onclick: () => { x.scrollIntoView({ block: 'center', behavior: 'smooth' }); state.tab = 'design'; select(x); }, onmouseenter: () => drawHover(x), onmouseleave: hideHover }, [
        h('div.main', [h('div.t1.mono', S.label(x)), h('div.t2', U.normText(x.textContent, 80))])
      ])));
    };
    fq.__peKeydown = (e) => { if (e.key === 'Enter') { runFind(); return true; } return false; };
    pb.appendChild(h('div', { style: { display: 'flex', gap: '6px' } }, [fq, h('button.btn.sm', { onclick: runFind, html: icon('search', 14) + ' Find' })]));
    pb.appendChild(results);

    pb.appendChild(sech('Search & replace text'));
    const fFind = h('input.inp', { placeholder: 'Find text' });
    const fRepl = h('input.inp', { placeholder: 'Replace with' });
    const cs = h('input', { type: 'checkbox' });
    const within = h('input', { type: 'checkbox' });
    pb.appendChild(h('div', { style: { display: 'grid', gap: '6px' } }, [fFind, fRepl]));
    pb.appendChild(h('div.foot', { style: { display: 'flex', gap: '14px', margin: '8px 0', color: 'var(--fg-2)', fontSize: '11.5px' } }, [
      h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [cs, 'Match case']),
      h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [within, 'Only inside selected element'])
    ]));
    pb.appendChild(h('button.btn.sm.primary', { onclick: () => searchReplace(fFind.value, fRepl.value, cs.checked, within.checked ? state.selected : null), html: icon('replace', 14) + ' Replace all' }));
  }

  function searchReplace(find, repl, caseSensitive, scopeEl) {
    if (!find) { toast('Enter the text to find.', 'alert'); return; }
    const rootEl = scopeEl && scopeEl.isConnected ? scopeEl : document.body;
    const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');
    const parents = new Set();
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode, p = t.parentElement;
      if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|TITLE)$/.test(p.tagName) || U.isOwnNode(p) || p.closest('[contenteditable="true"]')) continue;
      re.lastIndex = 0;
      if (re.test(t.nodeValue)) parents.add(p);
      if (parents.size > 500) break;
    }
    if (!parents.size) { toast('No matches for "' + find + '"', 'search'); return; }
    const changes = [];
    let count = 0;
    parents.forEach((p) => {
      if (p.childNodes.length === 1 && p.firstChild.nodeType === 3) {
        const nv = p.textContent.replace(re, () => { count++; return repl; });
        changes.push(buildChange(p, 'content', '', { text: nv }, 'Replace text in ' + S.label(p)));
      } else {
        const c = p.cloneNode(true);
        const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(re, () => { count++; return repl; });
        changes.push(buildChange(p, 'content', '', { html: U.sanitizeHTML(c.innerHTML) }, 'Replace text in ' + S.label(p)));
      }
    });
    commit(changes, 'Replace "' + find + '" → "' + repl + '" (' + count + ')');
    toast('Replaced ' + count + ' occurrence' + (count > 1 ? 's' : '') + ' in ' + parents.size + ' element' + (parents.size > 1 ? 's' : ''), 'check', 'ok', { label: 'Undo', fn: doUndo });
    renderPanel();
  }

  // ---- History tab -----------------------------------------------------------------
  function renderHistory() {
    const pb = els.pb;
    pb.appendChild(h('div.btnrow', [
      h('button.btn.sm', { onclick: doUndo, disabled: !H.canUndo || null, html: icon('undo', 14) + ' Undo' }),
      h('button.btn.sm', { onclick: doRedo, disabled: !H.canRedo || null, html: icon('redo', 14) + ' Redo' })
    ]));
    pb.appendChild(sech('This session'));
    const entries = H.entries();
    if (!entries.length) pb.appendChild(h('div.hint', 'No edits yet in this session. Undo history resets when the page reloads — your saved changes do not.'));
    entries.slice(0, 100).forEach((e, i) => pb.appendChild(h('div.item', [
      h('div.ticon', { html: icon(i === 0 ? 'check' : 'history', 14) }),
      h('div.main', [h('div.t1', e.label), h('div.t2', timeAgo(e.time) + ' · ' + e.changes.length + ' change' + (e.changes.length > 1 ? 's' : ''))])
    ])));
    pb.appendChild(sech('Saved changes timeline (this site)'));
    const all = store.data.mods.concat(store.data.css.map((c) => Object.assign({ isCss: true }, c))).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 80);
    if (!all.length) pb.appendChild(h('div.hint', 'Nothing saved for this site yet.'));
    all.forEach((m) => pb.appendChild(h('div.item' + (m.enabled === false ? '.off' : ''), [
      h('div.ticon', { html: icon(m.isCss ? 'code' : (TYPE_INFO[m.type] || ['code'])[0], 14) }),
      h('div.main', [h('div.t1', m.isCss ? 'CSS: ' + m.name : (m.label || m.type)), h('div.t2', new Date(m.updatedAt || m.createdAt).toLocaleString() + (m.scope === 'page' ? ' · ' + m.path : ' · whole site'))])
    ])));
  }

  function timeAgo(t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    return new Date(t).toLocaleTimeString();
  }

  // ======================================================================
  // Site-level actions
  // ======================================================================
  async function setSiteEnabled(on) {
    await store.setSiteEnabled(on);
    A.resync();
    toast(on ? 'Modifications enabled for ' + location.host : 'Modifications disabled for ' + location.host + ' (nothing was deleted)', on ? 'check' : 'eyeOff');
    renderPanel();
  }

  async function resetSite() {
    const n = store.data.mods.length + store.data.css.length;
    if (!n) { toast('There is nothing to reset on this site.', 'check'); return; }
    if (!(await confirmDialog('Reset ' + location.host + '?', 'This permanently deletes all ' + n + ' saved change' + (n > 1 ? 's' : '') + ' for this website. Export a backup from the dashboard first if you might need them.', 'Reset site'))) return;
    A.revertAll();
    await store.resetSite();
    H.clear();
    A.resync();
    state.selected = null;
    toast('All changes for this site were removed', 'reset', 'ok');
    renderPanel(); updateToolbar();
  }

  function openDashboard() {
    try { chrome.runtime.sendMessage({ type: 'openDashboard', origin: store.origin }, () => void chrome.runtime.lastError); }
    catch (e) { toast('Extension was reloaded — refresh this page.', 'alert', 'err'); }
  }

  // ======================================================================
  // Toasts, dialogs, shortcuts
  // ======================================================================
  let lastToast = '';
  function toast(msg, ic, kind, action) {
    if (!root || !state.active) return;
    if (msg === lastToast && els.toasts.childElementCount) return;
    lastToast = msg;
    const t = h('div.toast' + (kind ? '.' + kind : ''), [h('span', { html: icon(ic || 'check', 16) }), h('span', msg)]);
    if (action) t.appendChild(h('button.act', { onclick: () => { action.fn(); t.remove(); } }, action.label));
    els.toasts.appendChild(t);
    while (els.toasts.childElementCount > 3) els.toasts.firstChild.remove();
    setTimeout(() => { t.style.transition = 'opacity .25s'; t.style.opacity = '0'; setTimeout(() => { t.remove(); if (lastToast === msg) lastToast = ''; }, 260); }, kind === 'err' ? 6000 : 2800);
  }

  function modal(content, onClose) {
    state.modalOpen = true;
    const bg = h('div.modalbg', { onclick: (e) => { if (e.target === bg) close(null); } }, [content]);
    const close = (v) => { state.modalOpen = false; bg.remove(); if (onClose) onClose(v); };
    bg.__peKeydown = (e) => { if (e.key === 'Escape') { close(null); return true; } return false; };
    els.modal.appendChild(bg);
    return close;
  }

  function confirmDialog(title, msg, okLabel) {
    return new Promise((resolve) => {
      if (!root || !state.active) { resolve(window.confirm(title + '\n\n' + msg)); return; }
      let close;
      const ok = h('button.btn.primary', { style: { background: 'var(--danger)' }, onclick: () => close(true) }, okLabel || 'Confirm');
      const box = h('div.modal', [h('h3', title), h('p', msg), h('div.acts', [h('button.btn', { onclick: () => close(false) }, 'Cancel'), ok])]);
      close = modal(box, (v) => resolve(!!v));
      setTimeout(() => ok.focus(), 20);
    });
  }

  function promptDialog(title, label, value, multiline) {
    return new Promise((resolve) => {
      let close;
      const inp = multiline ? h('textarea.ta.code', { value: value || '', rows: 8, spellcheck: 'false' }) : h('input.inp.mono', { value: value || '', spellcheck: 'false' });
      inp.__peKeydown = (e) => { if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { close(inp.value); return true; } return false; };
      const box = h('div.modal', [h('h3', title), h('p', label), inp, h('div.acts', [h('button.btn', { onclick: () => close(null) }, 'Cancel'), h('button.btn.primary', { onclick: () => close(inp.value) }, 'Save')])]);
      close = modal(box, (v) => resolve(v));
      setTimeout(() => inp.focus(), 20);
    });
  }

  function showShortcuts() {
    const rows = [['Select element', 'Click'], ['Edit text inline', 'Double-click / T / Enter'], ['Save / cancel text', 'Enter / Esc'], ['Hide or show', 'H'], ['Delete', 'Del'], ['Duplicate', 'D'],
      ['Move (drag / arrows)', 'M'], ['Parent / child', '↑ / ↓'], ['Previous / next sibling', '← / →'], ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Shift+Z / Ctrl+Y'],
      ['Toggle select / interact mode', 'S'], ['Toggle inspector panel', 'P'], ['Preview original page', 'V'], ['Deselect / exit', 'Esc'], ['Toggle editor (anywhere)', 'Alt+Shift+E'], ['Preview original (anywhere)', 'Alt+Shift+P']];
    let close;
    const box = h('div.modal', [h('h3', 'Keyboard shortcuts'), h('p', 'Shortcuts work while editing mode is on and you are not typing in a field.'),
      h('div.shortcuts', rows.map((r) => [h('span', r[0]), h('span', r[1].split(' / ').map((k, i) => [i ? ' / ' : '', h('span.kbd', k)]))])),
      h('div.acts', [h('button.btn.primary', { onclick: () => close() }, 'Got it')])]);
    close = modal(box);
  }

  function copy(text) {
    const done = () => toast('Copied: ' + text.slice(0, 80), 'copy', 'ok');
    try { navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done)); } catch (e) { fallbackCopy(text, done); }
  }
  function fallbackCopy(text, done) {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    root.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed', 'alert', 'err'); }
    ta.remove();
  }

  // ======================================================================
  // External events
  // ======================================================================
  H.onChange(() => { if (!state.fromPanel) renderPanel(); updateToolbar(); });
  A.onChange(() => { if (state.panelOpen && els.tabs) renderTabs(); });

  function onExternal() {
    if (state.selected && !state.selected.isConnected) state.selected = null;
    renderPanel(); updateToolbar();
  }
  function onSettings() {
    applyTheme();
    if (els.toolbar && state.active) {
      // Rebuild toolbar labels if the setting changed
      const want = !!store.settings.toolbarLabels, has = !!els.toolbar.querySelector('.lbl');
      if (want !== has) { els.toolbar.remove(); buildToolbar(); placeToolbar(); updateToolbar(); }
    }
    renderPanel();
  }

  function selectContextTarget() {
    const el = state.lastContext;
    activate({ select: el && el.isConnected ? el : null, panel: !!el });
  }

  PE.editor = {
    activate, deactivate, toggle, installGlobalListeners, onExternal, onSettings, selectContextTarget, setPreview,
    markReady: () => readyResolve(),
    get active() { return state.active; }
  };
})();
