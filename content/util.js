/* Persistent Inspect Editor — shared utilities for content scripts.
 * All content scripts share one isolated-world global namespace: window.__PE
 */
(function () {
  'use strict';
  if (window.__PE && window.__PE.util) return;
  const PE = (window.__PE = window.__PE || {});

  const BLOCKED_TAGS = new Set([
    'SCRIPT', 'NOSCRIPT', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET',
    'BASE', 'META', 'LINK', 'STYLE', 'TEMPLATE', 'PORTAL'
  ]);
  const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'cite', 'data', 'ping', 'srcset']);

  // Trusted Types: some sites enforce `require-trusted-types-for 'script'`.
  // Our HTML is always sanitized before it reaches a sink, so a passthrough policy is safe.
  let ttPolicy = null;
  try {
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
      ttPolicy = window.trustedTypes.createPolicy('persistent-inspect-editor', { createHTML: (s) => s });
    }
  } catch (e) { ttPolicy = null; }
  function toTrusted(html) { return ttPolicy ? ttPolicy.createHTML(html) : html; }

  function isSafeUrl(value) {
    const v = String(value || '').replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
    if (v.startsWith('javascript:') || v.startsWith('vbscript:')) return false;
    if (v.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp|x-icon)[;,]/.test(v)) return false;
    return true;
  }

  function isSafeAttribute(name, value) {
    const n = String(name || '').trim().toLowerCase();
    if (!n || !/^[a-z_:][-a-z0-9_:.]*$/.test(n)) return false;
    if (n.startsWith('on')) return false; // event handlers — never allowed
    if (n === 'srcdoc' || n === 'is') return false;
    if (n.startsWith('data-pe-')) return false; // reserved for the extension
    if (URL_ATTRS.has(n) && value != null) {
      if (n === 'srcset') return String(value).split(',').every((part) => isSafeUrl(part.trim().split(/\s+/)[0]));
      return isSafeUrl(value);
    }
    if (n === 'style' && /expression\s*\(|javascript:/i.test(String(value || ''))) return false;
    return true;
  }

  function parseHTML(html) {
    const parser = new DOMParser();
    try {
      return parser.parseFromString(toTrusted(String(html)), 'text/html');
    } catch (e) {
      return parser.parseFromString(String(html), 'text/html');
    }
  }

  function sanitizeNodeTree(root) {
    const walker = [root];
    while (walker.length) {
      const node = walker.pop();
      const kids = Array.from(node.children || []);
      for (const child of kids) {
        if (BLOCKED_TAGS.has(child.tagName.toUpperCase())) { child.remove(); continue; }
        for (const attr of Array.from(child.attributes)) {
          if (!isSafeAttribute(attr.name, attr.value) && !attr.name.startsWith('data-pe-')) child.removeAttribute(attr.name);
        }
        walker.push(child);
      }
    }
    return root;
  }

  /** Sanitizes an HTML string: removes scripts, frames, event handlers and dangerous URLs. */
  function sanitizeHTML(html) {
    const doc = parseHTML(html);
    sanitizeNodeTree(doc.body);
    return doc.body.innerHTML;
  }

  /** Builds safe DOM nodes (owned by the current document) from an HTML string. */
  function htmlToFragment(html) {
    const doc = parseHTML(html);
    sanitizeNodeTree(doc.body);
    const frag = document.createDocumentFragment();
    for (const n of Array.from(doc.body.childNodes)) frag.appendChild(document.importNode(n, true));
    return frag;
  }

  /** Replaces children of `el` with sanitized HTML without using innerHTML on the live page. */
  function setSafeHTML(el, html) {
    const frag = htmlToFragment(html);
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(frag);
  }

  function uid(prefix) {
    return (prefix || 'm') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function debounce(fn, ms) {
    let t = null;
    const d = function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(() => { t = null; fn.apply(self, args); }, ms);
    };
    d.flush = function () { if (t) { clearTimeout(t); t = null; fn(); } };
    d.cancel = function () { clearTimeout(t); t = null; };
    return d;
  }

  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function deepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function cssEscape(s) {
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c);
  }

  function normText(s, max) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function siteKey(origin) { return 'site:' + origin; }

  function getOrigin() {
    // file:// pages have origin "null" — key them by "file://" + path directory instead.
    if (location.protocol === 'file:') return 'file://' + location.pathname;
    return location.origin;
  }

  function isOwnNode(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    return el.tagName === 'PE-EDITOR-ROOT' || !!(el.closest && el.closest('pe-editor-root'));
  }

  PE.util = {
    sanitizeHTML, htmlToFragment, setSafeHTML, isSafeAttribute, isSafeUrl, toTrusted,
    uid, debounce, clone, deepEqual, cssEscape, normText, escapeHTML, siteKey, getOrigin, isOwnNode
  };
})();
