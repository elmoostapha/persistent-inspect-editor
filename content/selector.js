/* Persistent Inspect Editor — robust element identification.
 *
 * describe(el)  -> a "target descriptor" { key, sel, alts[], fp }
 * resolve(desc) -> the matching live element (or null)
 *
 * Strategy: a ranked list of unique CSS selectors built from stable signals
 * (ids, test ids, ARIA/name/alt/href attributes, non-generated class names,
 * anchored ancestor paths) plus a fingerprint (tag, id, classes, attributes,
 * text, ancestor path, sibling index). Selectors are tried first, each hit is
 * verified against the fingerprint, and if every selector fails a fuzzy
 * fingerprint search over same-tag elements is used as a fallback.
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.selector) return;
  const { cssEscape, normText, uid } = PE.util;

  const FP_ATTRS = ['name', 'type', 'role', 'aria-label', 'alt', 'title', 'placeholder', 'href', 'src', 'for',
    'data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy', 'itemprop', 'action', 'value'];
  const UNIQUE_ATTRS = ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy', 'name', 'aria-label',
    'itemprop', 'alt', 'title', 'placeholder', 'for', 'href', 'src', 'action', 'role', 'type'];
  const STATE_CLASS = /^(is-|has-|js-|ng-|v-|active$|focus|hover|selected$|open$|opened$|closed$|show$|shown$|hidden$|visible$|current$|disabled$|loading|loaded$|collapsed$|expanded$|animate|fade|in$|out$)/i;

  /** element -> descriptor, so later edits of the same element reuse the original fingerprint */
  const known = new WeakMap();

  function isStableToken(s) {
    if (!s || s.length > 48) return false;
    if (/\d{4,}/.test(s)) return false;
    if (/^(css|sc|jsx|emotion|styled|chakra|mui|svelte|tw|astro|ember|ext-gen|yui_|ng-tns|_ngcontent|r-)[-_]?/i.test(s) && /\d|[A-Z]/.test(s.slice(3))) return false;
    if (/^[a-z]{1,3}[A-Z0-9][a-zA-Z0-9]{4,}$/.test(s) && /\d/.test(s)) return false; // e.g. "aB3xYz"
    if (/__[a-zA-Z0-9_-]{5,}$/.test(s) && /\d/.test(s)) return false;           // CSS modules "Btn_root__a1B2c"
    if (/(^|[-_])[a-f0-9]{6,}($|[-_])/i.test(s) && /\d/.test(s)) return false;  // hashes
    if (/^:r[0-9a-z]+:$/i.test(s) || /^(radix|headlessui|react|mui|downshift|aria)-/i.test(s)) return false;
    if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return false; // uuid
    return true;
  }

  function stableClasses(el) {
    const out = [];
    for (const c of Array.from(el.classList || [])) {
      if (c.startsWith('pe-')) continue;
      if (STATE_CLASS.test(c)) continue;
      if (!isStableToken(c)) continue;
      out.push(c);
    }
    return out;
  }

  function attrSel(tag, name, value) {
    const v = String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return tag + '[' + name + '="' + v + '"]';
  }

  function isUnique(sel, el) {
    try {
      const list = document.querySelectorAll(sel);
      return list.length === 1 && (!el || list[0] === el);
    } catch (e) { return false; }
  }

  function simpleUniqueSelector(el) {
    const tag = el.tagName.toLowerCase();
    if (el.hasAttribute('data-pe-clone')) return '[data-pe-clone="' + el.getAttribute('data-pe-clone') + '"]';
    if (el.id && isStableToken(el.id)) {
      const s = '#' + cssEscape(el.id);
      if (isUnique(s, el)) return s;
    }
    for (const a of ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy']) {
      const v = el.getAttribute(a);
      if (v && v.length < 100 && !/\n/.test(v)) {
        const s = attrSel(tag, a, v);
        if (isUnique(s, el)) return s;
      }
    }
    return null;
  }

  function segment(node) {
    const tag = node.tagName.toLowerCase();
    let seg = tag;
    const cls = stableClasses(node).slice(0, 2);
    if (cls.length) seg += '.' + cls.map(cssEscape).join('.');
    const parent = node.parentElement;
    if (parent) {
      const same = Array.from(parent.children).filter((c) => {
        try { return c.matches(seg); } catch (e) { return false; }
      });
      if (same.length > 1) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        seg += ':nth-of-type(' + (sameTag.indexOf(node) + 1) + ')';
      }
    }
    return seg;
  }

  function structuralPath(el) {
    const parts = [];
    let n = el;
    while (n && n.nodeType === 1 && n !== document.documentElement) {
      if (n === document.body) { parts.unshift('body'); break; }
      const tag = n.tagName.toLowerCase();
      const parent = n.parentElement;
      if (!parent) { parts.unshift(tag); break; }
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === n.tagName);
      parts.unshift(sameTag.length > 1 ? tag + ':nth-of-type(' + (sameTag.indexOf(n) + 1) + ')' : tag);
      n = parent;
    }
    return parts.join(' > ');
  }

  function buildCandidates(el) {
    const out = [];
    const push = (s) => { if (s && out.indexOf(s) === -1 && isUnique(s, el)) out.push(s); };
    const tag = el.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body' || tag === 'head') return [tag];

    if (el.hasAttribute('data-pe-clone')) out.push('[data-pe-clone="' + el.getAttribute('data-pe-clone') + '"]');
    if (el.id && isStableToken(el.id)) push('#' + cssEscape(el.id));

    for (const a of UNIQUE_ATTRS) {
      if (out.length >= 3) break;
      const v = el.getAttribute(a);
      if (!v || v.length > 160 || /[\n\r]/.test(v)) continue;
      if ((a === 'href' || a === 'src') && (v.startsWith('data:') || v.length > 160)) continue;
      push(attrSel(tag, a, v));
    }

    const cls = stableClasses(el);
    if (cls.length) {
      push(tag + '.' + cls.slice(0, 3).map(cssEscape).join('.'));
      if (cls.length > 1) push(tag + '.' + cssEscape(cls[0]));
    }

    // Anchored path: nearest ancestor with an id/test-id, then a short relative path.
    let anchor = el.parentElement, rel = [segment(el)], depth = 0;
    while (anchor && anchor !== document.body && anchor !== document.documentElement && depth < 8) {
      const a = simpleUniqueSelector(anchor);
      if (a) { push(a + ' > ' + rel.join(' > ')); break; }
      rel.unshift(segment(anchor));
      anchor = anchor.parentElement;
      depth++;
    }
    // Class-path without anchor (body-rooted, short)
    if (out.length < 2) push(rel.join(' > '));
    // Structural fallback (always last; least resilient)
    push(structuralPath(el));
    return out;
  }

  function ancestorPath(el) {
    const path = [];
    let n = el.parentElement, i = 0;
    while (n && n !== document.documentElement && i < 5) {
      path.push(n.tagName.toLowerCase() + (n.id && isStableToken(n.id) ? '#' + n.id : '') + (stableClasses(n)[0] ? '.' + stableClasses(n)[0] : ''));
      n = n.parentElement; i++;
    }
    return path;
  }

  function fingerprint(el) {
    const attrs = {};
    for (const a of FP_ATTRS) {
      const v = el.getAttribute(a);
      if (v != null && v.length < 300) attrs[a] = v;
    }
    const parent = el.parentElement;
    const idx = parent ? Array.from(parent.children).filter((c) => c.tagName === el.tagName).indexOf(el) : 0;
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      cls: stableClasses(el).slice(0, 8),
      attrs,
      text: normText(el.textContent, 120),
      path: ancestorPath(el),
      idx
    };
  }

  function describe(el) {
    if (known.has(el)) return known.get(el);
    const cands = buildCandidates(el);
    const desc = { key: uid('t'), sel: cands[0] || structuralPath(el), alts: cands.slice(1, 5), fp: fingerprint(el) };
    known.set(el, desc);
    return desc;
  }

  /** Registers the descriptor that resolved to `el` so future edits keep the same identity. */
  function remember(el, desc) { if (el && desc && !known.has(el)) known.set(el, desc); }
  function knownDescriptor(el) { return known.get(el) || null; }

  function score(el, fp) {
    if (!el || el.tagName.toLowerCase() !== fp.tag) return 0;
    let total = 0, got = 0;
    if (fp.id) { total += 3; if (el.id === fp.id) got += 3; }
    if (fp.cls && fp.cls.length) {
      total += 2;
      const have = fp.cls.filter((c) => el.classList.contains(c)).length;
      got += 2 * (have / fp.cls.length);
    }
    const attrKeys = Object.keys(fp.attrs || {});
    for (const a of attrKeys) {
      const w = (a === 'href' || a === 'src') ? 1.5 : 1;
      total += w;
      const v = el.getAttribute(a);
      if (v === fp.attrs[a]) got += w;
      else if (v && (a === 'href' || a === 'src')) {
        try { if (new URL(v, location.href).pathname === new URL(fp.attrs[a], location.href).pathname) got += w * 0.6; } catch (e) { /* ignore */ }
      }
    }
    if (fp.text) {
      total += 3;
      const t = normText(el.textContent, 120);
      if (t === fp.text) got += 3;
      else if (t && (t.startsWith(fp.text.slice(0, 30)) || fp.text.startsWith(t.slice(0, 30)))) got += 1.5;
    } else {
      total += 0.5; if (!normText(el.textContent, 5)) got += 0.5;
    }
    if (fp.path && fp.path.length) {
      total += 2;
      const p = ancestorPath(el);
      let m = 0;
      for (let i = 0; i < fp.path.length; i++) if (p[i] === fp.path[i]) m++;
      got += 2 * (m / fp.path.length);
    }
    total += 0.5;
    const parent = el.parentElement;
    if (parent && Array.from(parent.children).filter((c) => c.tagName === el.tagName).indexOf(el) === fp.idx) got += 0.5;
    return total ? got / total : 0;
  }

  const lastFuzzy = new Map();

  /**
   * Resolves a descriptor to a live element.
   * @returns {{el: Element|null, via: string, score: number}}
   */
  function resolveDetailed(desc, opts) {
    opts = opts || {};
    const fp = desc.fp || { tag: '*' };
    const sels = [desc.sel].concat(desc.alts || []);
    let best = null, bestScore = 0, via = '';
    for (let i = 0; i < sels.length; i++) {
      const sel = sels[i];
      if (!sel) continue;
      let list;
      try { list = document.querySelectorAll(sel); } catch (e) { continue; }
      if (!list.length) continue;
      if (sel.startsWith('[data-pe-clone=')) return { el: list[0], via: sel, score: 1 };
      if (list.length === 1 && list[0].tagName.toLowerCase() === fp.tag &&
          (/^#[^\s>+~]+$/.test(sel) || /\[data-(testid|test|test-id|qa|cy)=/.test(sel))) {
        return { el: list[0], via: sel, score: Math.max(0.9, score(list[0], fp)) };
      }
      const structural = sel === sels[sels.length - 1] && /nth-of-type/.test(sel) && sel.startsWith('body');
      const limit = Math.min(list.length, 40);
      for (let j = 0; j < limit; j++) {
        const s = score(list[j], fp) + (list.length === 1 ? 0.15 : 0) - (structural ? 0.1 : 0);
        if (s > bestScore) { bestScore = s; best = list[j]; via = sel; }
      }
      if (best && bestScore >= 0.8) break;
    }
    if (best && bestScore >= 0.5) return { el: best, via, score: bestScore };

    // Fuzzy fingerprint search — rate limited per descriptor since it scans the DOM.
    const now = Date.now();
    const lf = lastFuzzy.get(desc.key) || 0;
    if (!opts.force && now - lf < 2500) return { el: null, via: '', score: bestScore };
    lastFuzzy.set(desc.key, now);
    if (fp.id) {
      const byId = document.getElementById(fp.id);
      if (byId && score(byId, fp) >= 0.55) return { el: byId, via: 'fingerprint:id', score: score(byId, fp) };
    }
    if (!fp.tag || fp.tag === '*') return { el: null, via: '', score: 0 };
    const pool = document.getElementsByTagName(fp.tag);
    const n = Math.min(pool.length, 6000);
    let first = null, s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const el = pool[i];
      if (PE.util.isOwnNode(el)) continue;
      const s = score(el, fp);
      if (s > s1) { s2 = s1; s1 = s; first = el; } else if (s > s2) { s2 = s; }
    }
    if (first && (s1 >= 0.85 || (s1 >= 0.72 && s1 - s2 >= 0.08))) return { el: first, via: 'fingerprint', score: s1 };
    // Unique exact-text fallback when a site renames both classes and wrapper elements
    if (first && fp.text && fp.text.length >= 12 && normText(first.textContent, 120) === fp.text && s1 >= 0.42 && s1 - s2 >= 0.25) {
      return { el: first, via: 'fingerprint:text', score: s1 };
    }
    return { el: null, via: '', score: s1 };
  }

  function resolve(desc, opts) { return resolveDetailed(desc, opts).el; }

  /** Short human readable label, e.g. `h1#title.big` */
  function label(el) {
    if (!el || !el.tagName) return '';
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const cls = Array.from(el.classList || []).filter((c) => !c.startsWith('pe-')).slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    return s;
  }

  function bestSelector(el) {
    const c = buildCandidates(el);
    return c[0] || structuralPath(el);
  }

  PE.selector = { describe, resolve, resolveDetailed, remember, knownDescriptor, label, bestSelector, structuralPath, stableClasses, score, fingerprint };
})();
