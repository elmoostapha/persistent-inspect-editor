/* Persistent Inspect Editor — applies saved modifications to the live DOM.
 * Every applied mod keeps a record with revert() and verify() so changes can be
 * undone, toggled, previewed and re-asserted (when a site re-renders) without
 * ever being applied twice.
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.applier) return;
  const { setSafeHTML, htmlToFragment, isSafeAttribute } = PE.util;
  const store = PE.store;

  const applied = new Map();     // modId -> record
  const unresolved = new Map();  // modId -> { mod, reason, since }
  const cssSheets = new Map();   // cssId -> { sheet, text, important, status }
  let styleFallbackEl = null;
  let busy = 0;
  let preview = false;
  const listeners = new Set();

  function mutate(fn) {
    busy++;
    try { return fn(); } finally {
      busy--;
      if (!busy && PE.observer) PE.observer.drain();
    }
  }

  function setDisplayNone(el) {
    const ov = el.style.getPropertyValue('display'), op = el.style.getPropertyPriority('display');
    el.style.setProperty('display', 'none', 'important');
    return {
      revert() { if (ov) el.style.setProperty('display', ov, op); else el.style.removeProperty('display'); },
      verify() { return el.style.getPropertyValue('display') === 'none' && el.style.getPropertyPriority('display') === 'important'; }
    };
  }

  const HANDLERS = {
    style(el, m) {
      const p = m.data.prop, v = String(m.data.value == null ? '' : m.data.value);
      const ov = el.style.getPropertyValue(p), op = el.style.getPropertyPriority(p);
      el.style.setProperty(p, v, m.data.important === false ? '' : 'important');
      const now = el.style.getPropertyValue(p);
      return {
        error: v && !now ? 'Invalid value "' + v + '" for ' + p : '',
        revert() { if (ov) el.style.setProperty(p, ov, op); else el.style.removeProperty(p); },
        verify() { return el.style.getPropertyValue(p) === now; }
      };
    },

    content(el, m) {
      const origNodes = Array.from(el.childNodes);
      if (m.data.text != null) {
        const text = String(m.data.text);
        const hasChildElements = el.children && el.children.length > 0;
        if (!hasChildElements) {
          if (origNodes.length === 1 && origNodes[0].nodeType === 3) {
            const tn = origNodes[0], ov = tn.nodeValue;
            tn.nodeValue = text;
            return {
              revert() { if (tn.parentNode === el) tn.nodeValue = ov; else restore(el, origNodes); },
              verify() { return tn.parentNode === el && tn.nodeValue === text; }
            };
          }
          el.textContent = text;
          return { revert() { restore(el, origNodes); }, verify() { return el.textContent === text; } };
        }
        // Preserve icons (<svg>, <img>, <i>) and child layout wrappers — only update text nodes!
        const SKIP = { SVG: 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1 };
        const textNodes = [];
        const walk = (node) => {
          for (const child of Array.from(node.childNodes || [])) {
            if (child.nodeType === 3) {
              if (String(child.nodeValue || '').trim()) textNodes.push(child);
            } else if (child.nodeType === 1 && !SKIP[child.tagName.toUpperCase()]) {
              walk(child);
            }
          }
        };
        walk(el);
        if (textNodes.length) {
          const saved = textNodes.map((n) => ({ n, ov: n.nodeValue }));
          const first = saved[0];
          const lead = (/^\s+/.exec(first.ov) || [''])[0];
          const trail = (/\s+$/.exec(first.ov) || [''])[0];
          const finalVal = (lead && !/^\s/.test(text) ? lead : '') + text + (trail && !/\s$/.test(text) ? trail : '');
          first.n.nodeValue = finalVal;
          for (let i = 1; i < saved.length; i++) saved[i].n.nodeValue = '';
          return {
            revert() { saved.forEach((x) => { if (x.n.parentNode) x.n.nodeValue = x.ov; }); },
            verify() { return first.n.isConnected && first.n.nodeValue === finalVal; }
          };
        }
        // Container had only icons/elements and no text nodes yet: append text without removing icons
        const added = document.createTextNode(text);
        el.appendChild(added);
        return {
          revert() { if (added.parentNode) added.parentNode.removeChild(added); },
          verify() { return added.parentNode === el && added.nodeValue === text; }
        };
      }
      setSafeHTML(el, m.data.html || '');
      const sig = el.innerHTML;
      return { revert() { restore(el, origNodes); }, verify() { return el.innerHTML === sig; } };
    },

    attr(el, m) {
      const name = m.data.name, val = m.data.value;
      if (val != null && !isSafeAttribute(name, val)) return { error: 'Blocked unsafe attribute ' + name, revert() {}, verify() { return true; } };
      const had = el.hasAttribute(name), ov = el.getAttribute(name);
      if (val == null) el.removeAttribute(name); else el.setAttribute(name, val);
      return {
        revert() { if (had) el.setAttribute(name, ov); else el.removeAttribute(name); },
        verify() { return val == null ? !el.hasAttribute(name) : el.getAttribute(name) === String(val); }
      };
    },

    image(el, m) {
      const src = m.data.src;
      if (!PE.util.isSafeUrl(src)) return { error: 'Blocked unsafe image URL', revert() {}, verify() { return true; } };
      if (el.tagName !== 'IMG') {
        // Non-<img> elements: use a background image instead.
        return HANDLERS.style(el, { data: { prop: 'background-image', value: 'url("' + src.replace(/"/g, '%22') + '")' } });
      }
      const saved = { src: el.getAttribute('src'), srcset: el.getAttribute('srcset'), sizes: el.getAttribute('sizes'), hadSrcset: el.hasAttribute('srcset') };
      const sources = el.parentElement && el.parentElement.tagName === 'PICTURE'
        ? Array.from(el.parentElement.querySelectorAll('source')).map((s) => ({ s, srcset: s.getAttribute('srcset') })) : [];
      el.removeAttribute('srcset');
      el.setAttribute('src', src);
      sources.forEach((x) => x.s.setAttribute('srcset', src));
      if (m.data.alt != null) el.setAttribute('alt', m.data.alt);
      return {
        revert() {
          if (saved.src != null) el.setAttribute('src', saved.src); else el.removeAttribute('src');
          if (saved.hadSrcset) el.setAttribute('srcset', saved.srcset);
          sources.forEach((x) => { if (x.srcset != null) x.s.setAttribute('srcset', x.srcset); });
        },
        verify() { return el.getAttribute('src') === src && !el.hasAttribute('srcset'); }
      };
    },

    icon(el, m) {
      const body = String(m.data.body || '');
      const strokeWidth = String(m.data.strokeWidth || '2');
      const isSvg = el.tagName.toLowerCase() === 'svg';
      const origNodes = Array.from(el.childNodes);
      if (isSvg) {
        const attrs = ['viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'];
        const savedAttrs = {};
        attrs.forEach((a) => { savedAttrs[a] = el.hasAttribute(a) ? el.getAttribute(a) : null; });
        const doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg">' + body + '</svg>', 'image/svg+xml');
        const parsedSvg = doc.documentElement;
        while (el.firstChild) el.removeChild(el.firstChild);
        if (parsedSvg && parsedSvg.tagName.toLowerCase() === 'svg') {
          Array.from(parsedSvg.childNodes).forEach((n) => el.appendChild(document.importNode(n, true)));
        }
        el.setAttribute('viewBox', '0 0 24 24');
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', 'currentColor');
        el.setAttribute('stroke-width', strokeWidth);
        el.setAttribute('stroke-linecap', 'round');
        el.setAttribute('stroke-linejoin', 'round');
        el.setAttribute('data-pe-icon', m.data.iconId || 'custom');
        return {
          revert() {
            el.removeAttribute('data-pe-icon');
            attrs.forEach((a) => { if (savedAttrs[a] != null) el.setAttribute(a, savedAttrs[a]); else el.removeAttribute(a); });
            restore(el, origNodes);
          },
          verify() { return el.getAttribute('data-pe-icon') === (m.data.iconId || 'custom'); }
        };
      }
      // Non-SVG icon element (e.g., <i> or icon <span>): replace inner content with an inline SVG
      const origCls = el.getAttribute('class');
      const svgMarkup = '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + strokeWidth + '" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle">' + body + '</svg>';
      setSafeHTML(el, svgMarkup);
      el.setAttribute('data-pe-icon', m.data.iconId || 'custom');
      return {
        revert() {
          el.removeAttribute('data-pe-icon');
          if (origCls != null) el.setAttribute('class', origCls);
          restore(el, origNodes);
        },
        verify() { return el.getAttribute('data-pe-icon') === (m.data.iconId || 'custom'); }
      };
    },

    iconColor(el, m) {
      const color = String(m.data.color || '');
      const saved = [];
      const setP = (node, prop, val) => {
        saved.push({ node, prop, ov: node.style.getPropertyValue(prop), op: node.style.getPropertyPriority(prop) });
        node.style.setProperty(prop, val, 'important');
      };
      setP(el, 'color', color);
      const svg = el.tagName.toLowerCase() === 'svg' ? el : (el.querySelector && el.querySelector('svg'));
      if (svg) {
        if (svg !== el) setP(svg, 'color', color);
        const shapes = [svg].concat(Array.from(svg.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse,g')));
        shapes.forEach((s) => {
          const f = s.getAttribute('fill');
          const st = s.getAttribute('stroke');
          if (f && f !== 'none' && f !== 'transparent') setP(s, 'fill', color);
          if (st && st !== 'none' && st !== 'transparent') setP(s, 'stroke', color);
          if (s !== svg && !f && !st && (!svg.getAttribute('fill') || svg.getAttribute('fill') !== 'none')) {
            setP(s, 'fill', color);
          }
        });
      }
      return {
        revert() {
          saved.reverse().forEach((x) => {
            if (x.ov) x.node.style.setProperty(x.prop, x.ov, x.op);
            else x.node.style.removeProperty(x.prop);
          });
        },
        verify() { return el.style.getPropertyValue('color') === color || el.style.getPropertyValue('color') !== ''; }
      };
    },

    hide(el) { return setDisplayNone(el); },

    delete(el) {
      const r = setDisplayNone(el);
      el.setAttribute('data-pe-deleted', '');
      return { revert() { r.revert(); el.removeAttribute('data-pe-deleted'); }, verify: r.verify };
    },

    insert(el, m) {
      const frag = htmlToFragment(m.data.html || '');
      let node;
      const elems = Array.from(frag.childNodes).filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim()));
      if (elems.length === 1 && elems[0].nodeType === 1) node = elems[0];
      else { node = document.createElement('div'); node.style.display = 'contents'; node.appendChild(frag); }
      node.setAttribute('data-pe-clone', m.id);
      const pos = ['beforebegin', 'afterend', 'afterbegin', 'beforeend'].indexOf(m.data.position) >= 0 ? m.data.position : 'afterend';
      if ((pos === 'beforebegin' || pos === 'afterend') && !el.parentElement) return { error: 'Cannot insert next to the root element', revert() {}, verify() { return true; } };
      el.insertAdjacentElement(pos, node);
      return {
        node,
        revert() { node.remove(); },
        verify() { return node.isConnected; }
      };
    },

    move(el, m) {
      const anchor = PE.selector.resolve(m.data.anchor, { force: true });
      if (!anchor) return { missing: 'Move destination element not found', revert() {}, verify() { return true; } };
      if (anchor === el || el.contains(anchor)) return { error: 'Invalid move destination', revert() {}, verify() { return true; } };
      const parent = el.parentNode, next = el.nextSibling;
      const pos = m.data.position === 'beforebegin' ? 'beforebegin' : (m.data.position === 'afterbegin' ? 'afterbegin' : (m.data.position === 'beforeend' ? 'beforeend' : 'afterend'));
      anchor.insertAdjacentElement(pos, el);
      return {
        revert() {
          if (!parent) return;
          if (next && next.parentNode === parent) parent.insertBefore(el, next); else parent.appendChild(el);
        },
        verify() {
          if (!anchor.isConnected) return true; // anchor re-rendered: re-resolve on next pass
          if (pos === 'beforebegin') return el.nextElementSibling === anchor;
          if (pos === 'afterend') return anchor.nextElementSibling === el;
          return el.parentElement === anchor;
        }
      };
    }
  };

  function restore(el, nodes) {
    while (el.firstChild) el.removeChild(el.firstChild);
    nodes.forEach((n) => el.appendChild(n));
  }

  function isActive(m) {
    if (preview) return false;
    return store.activeMods().indexOf(m) !== -1;
  }

  /** Apply a single mod if it isn't already applied (and still effective). */
  function ensure(m, cache) {
    let rec = applied.get(m.id);
    if (rec) {
      const stale = rec.updatedAt !== m.updatedAt || rec.type !== m.type;
      const connected = rec.el.isConnected && (!rec.node || rec.node.isConnected);
      if (!stale && connected) {
        const lock = PE.editingLock;
        if (lock && (lock === rec.el || lock.contains(rec.el) || rec.el.contains(lock))) return true;
        let ok = true;
        try { ok = rec.verify(); } catch (e) { ok = true; }
        if (ok) return true;
        // The page overwrote our change — re-assert, but never fight forever.
        const now = Date.now();
        rec.fixes = (rec.fixes || []).filter((t) => now - t < 10000);
        if (rec.fixes.length >= 12) return true;
        rec.fixes.push(now);
        const fixes = rec.fixes;
        try { rec.revert(); } catch (e) { /* ignore */ }
        applied.delete(m.id);
        const ok2 = applyNew(m, rec.el);
        const r2 = applied.get(m.id); if (r2) r2.fixes = fixes;
        return ok2;
      }
      if (!stale && !rec.el.isConnected) { applied.delete(m.id); }
      else { try { rec.revert(); } catch (e) { /* ignore */ } applied.delete(m.id); }
    }
    let el = cache && cache.get(m.target.key);
    if (!el || !el.isConnected) {
      el = PE.selector.resolve(m.target);
      if (el && cache) cache.set(m.target.key, el);
    }
    if (!el) {
      if (!unresolved.has(m.id)) unresolved.set(m.id, { mod: m, reason: 'Element not found on this page (it may not be loaded yet, or the site changed its layout).', since: Date.now() });
      return false;
    }
    return applyNew(m, el);
  }

  function applyNew(m, el) {
    const h = HANDLERS[m.type];
    if (!h) { unresolved.set(m.id, { mod: m, reason: 'Unknown modification type "' + m.type + '"', since: Date.now() }); return false; }
    let r;
    try { r = h(el, m); } catch (e) {
      unresolved.set(m.id, { mod: m, reason: 'Could not apply: ' + e.message, since: Date.now() });
      return false;
    }
    if (r.missing) { unresolved.set(m.id, { mod: m, reason: r.missing, since: Date.now() }); return false; }
    PE.selector.remember(el, m.target);
    applied.set(m.id, { el, node: r.node, type: m.type, updatedAt: m.updatedAt, revert: r.revert, verify: r.verify, error: r.error || '' });
    if (r.error) unresolved.set(m.id, { mod: m, reason: r.error, since: Date.now() });
    else unresolved.delete(m.id);
    return true;
  }

  function applyAll() {
    if (!store.loaded) return;
    mutate(() => {
      const active = preview ? [] : store.activeMods();
      const activeIds = new Set(active.map((m) => m.id));
      // Revert mods that are no longer active (disabled, deleted, other page)
      Array.from(applied.keys()).reverse().forEach((id) => {
        if (!activeIds.has(id)) { const r = applied.get(id); try { r.revert(); } catch (e) { /* ignore */ } applied.delete(id); }
      });
      Array.from(unresolved.keys()).forEach((id) => { if (!activeIds.has(id)) unresolved.delete(id); });
      const cache = new Map();
      for (const m of active) ensure(m, cache);
      ensureCss();
    });
    emit();
  }

  function revertAll() {
    mutate(() => {
      Array.from(applied.keys()).reverse().forEach((id) => {
        const r = applied.get(id);
        try { r.revert(); } catch (e) { /* ignore */ }
      });
      applied.clear();
      unresolved.clear();
    });
    emit();
  }

  /** Revert one mod and re-apply its current stored version (if active). */
  function refresh(id) {
    mutate(() => {
      // Revert later-applied mods on the same element first to keep restore order sane.
      const rec = applied.get(id);
      if (rec) { try { rec.revert(); } catch (e) { /* ignore */ } applied.delete(id); }
      unresolved.delete(id);
      const m = store.getMod(id);
      if (m && isActive(m)) ensure(m, null);
    });
    emit();
  }

  function resync() { revertAll(); rebuildCss(); applyAll(); }

  // ---- Custom CSS -------------------------------------------------------------
  function forceImportant(rules) {
    for (const r of Array.from(rules)) {
      if (r.style) {
        for (let i = 0; i < r.style.length; i++) {
          const p = r.style[i];
          r.style.setProperty(p, r.style.getPropertyValue(p), 'important');
        }
      }
      if (r.cssRules && r.cssRules.length) forceImportant(r.cssRules);
    }
  }

  function compileCss(entry) {
    const text = String(entry.css || '').replace(/@import[^;]*;?/gi, '/* @import removed */');
    const sheet = new CSSStyleSheet();
    let status = { ok: true, rules: 0, error: '' };
    try {
      sheet.replaceSync(text);
      if (entry.important !== false) forceImportant(sheet.cssRules);
      status.rules = sheet.cssRules.length;
      if (text.replace(/\/\*[\s\S]*?\*\//g, '').trim() && !status.rules) status = { ok: false, rules: 0, error: 'No valid CSS rules found — check the syntax.' };
    } catch (e) { status = { ok: false, rules: 0, error: e.message }; }
    return { sheet, status };
  }

  function rebuildCss() {
    const active = preview ? [] : store.activeCss();
    const ids = new Set(active.map((c) => c.id));
    for (const id of Array.from(cssSheets.keys())) if (!ids.has(id)) cssSheets.delete(id);
    for (const c of active) {
      const cur = cssSheets.get(c.id);
      if (cur && cur.text === c.css && cur.important === c.important) continue;
      const { sheet, status } = compileCss(c);
      cssSheets.set(c.id, { sheet, text: c.css, important: c.important, status });
    }
    installSheets(true);
    emit();
  }

  function ourSheets() { return Array.from(cssSheets.values()).map((x) => x.sheet); }

  function installSheets(force) {
    const ours = ourSheets();
    try {
      const cur = Array.from(document.adoptedStyleSheets || []);
      const all = new Set(Array.from(cssSheets.values()).map((x) => x.sheet));
      const missing = ours.some((s) => cur.indexOf(s) === -1);
      const stale = cur.some((s) => s.__peSheet && !all.has(s));
      if (!force && !missing && !stale) return;
      ours.forEach((s) => { s.__peSheet = true; });
      document.adoptedStyleSheets = cur.filter((s) => !s.__peSheet).concat(ours);
    } catch (e) {
      // Fallback: a <style> element (serialized from the processed CSSOM).
      if (!styleFallbackEl) { styleFallbackEl = document.createElement('style'); styleFallbackEl.setAttribute('data-pe-style', ''); }
      const text = ours.map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('\n')).join('\n');
      if (styleFallbackEl.textContent !== text) styleFallbackEl.textContent = text;
      if (!styleFallbackEl.isConnected) (document.head || document.documentElement).appendChild(styleFallbackEl);
    }
  }
  function ensureCss() { installSheets(false); }

  function cssStatus(id) { const x = cssSheets.get(id); return x ? x.status : null; }

  /** Live preview for the CSS editor without saving */
  function previewCss(entry) {
    const { sheet, status } = compileCss(entry);
    cssSheets.set(entry.id, { sheet, text: entry.css, important: entry.important, status });
    installSheets(true);
    return status;
  }

  // ---- Queries ----------------------------------------------------------------
  function elementFor(id) { const r = applied.get(id); return r ? r.el : null; }
  function nodeFor(id) { const r = applied.get(id); return r ? (r.node || r.el) : null; }
  function modsForElement(el) {
    const out = [];
    for (const m of store.data.mods) {
      const r = applied.get(m.id);
      if (r && (r.el === el || r.node === el)) out.push(m);
      else if (!r) { const d = PE.selector.knownDescriptor(el); if (d && d.key === m.target.key) out.push(m); }
    }
    return out;
  }
  function isApplied(id) { return applied.has(id); }
  function unresolvedList() { return Array.from(unresolved.values()); }
  function errorFor(id) { const u = unresolved.get(id); return u ? u.reason : ''; }

  function setPreview(on) {
    preview = !!on;
    if (preview) { revertAll(); rebuildCss(); } else { rebuildCss(); applyAll(); }
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  let emitT = null;
  function emit() { clearTimeout(emitT); emitT = setTimeout(() => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }), 30); }

  PE.applier = {
    applyAll, revertAll, refresh, resync, rebuildCss, previewCss, cssStatus, ensureCss, mutate,
    elementFor, nodeFor, modsForElement, isApplied, unresolvedList, errorFor, setPreview, onChange,
    get busy() { return busy > 0; },
    get preview() { return preview; },
    get appliedCount() { return applied.size; }
  };
})();
