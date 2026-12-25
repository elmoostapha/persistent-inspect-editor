/* Persistent Inspect Editor — storage layer (chrome.storage.local, keyed by origin).
 *
 * Storage layout:
 *   "settings"        -> global settings object
 *   "site:<origin>"   -> { v, origin, enabled, title, createdAt, updatedAt, mods[], css[] }
 *
 * mod = { id, type, key, target, scope:'site'|'page', path, enabled, label, data, createdAt, updatedAt }
 * css = { id, name, css, enabled, important, scope, path, createdAt, updatedAt }
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.store) return;
  const { siteKey, getOrigin, uid, clone } = PE.util;

  const DEFAULT_SETTINGS = {
    theme: 'system',          // system | light | dark
    defaultScope: 'site',     // site | page
    globalEnabled: true,      // master switch for applying modifications everywhere
    reapplyDynamic: true,     // watch DOM for SPA / lazy content
    toolbarLabels: false,
    showUnresolvedToast: true
  };

  const instanceId = uid('w');
  const listeners = new Set();
  const statusListeners = new Set();
  let status = { state: 'idle', message: '' };

  const store = {
    origin: getOrigin(),
    key: null,
    data: null,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    loaded: false,
    contextValid: true
  };
  store.key = siteKey(store.origin);

  function emptySite() {
    const now = Date.now();
    return { v: 1, origin: store.origin, enabled: true, title: '', createdAt: now, updatedAt: now, mods: [], css: [] };
  }

  function setStatus(state, message) {
    status = { state, message: message || '' };
    statusListeners.forEach((fn) => { try { fn(status); } catch (e) { console.error(e); } });
  }

  function chromeOK() {
    try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
  }

  function storageGet(keys) {
    return new Promise((resolve, reject) => {
      if (!chromeOK()) return reject(new Error('Extension context invalidated. Reload the page.'));
      chrome.storage.local.get(keys, (res) => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message)); else resolve(res);
      });
    });
  }
  function storageSet(obj) {
    return new Promise((resolve, reject) => {
      if (!chromeOK()) return reject(new Error('Extension was reloaded or updated — refresh this page to keep editing.'));
      chrome.storage.local.set(obj, () => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message)); else resolve();
      });
    });
  }
  function storageRemove(keys) {
    return new Promise((resolve, reject) => {
      if (!chromeOK()) return reject(new Error('Extension context invalidated.'));
      chrome.storage.local.remove(keys, () => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message)); else resolve();
      });
    });
  }

  store.load = async function () {
    const res = await storageGet([store.key, 'settings']);
    store.settings = Object.assign({}, DEFAULT_SETTINGS, res.settings || {});
    store.data = normalize(res[store.key]) || emptySite();
    store.loaded = true;
    return store.data;
  };

  function normalize(d) {
    if (!d || typeof d !== 'object') return null;
    d.mods = Array.isArray(d.mods) ? d.mods.filter((m) => m && m.id && m.type) : [];
    d.css = Array.isArray(d.css) ? d.css.filter((c) => c && c.id) : [];
    if (d.enabled === undefined) d.enabled = true;
    d.origin = d.origin || store.origin;
    return d;
  }

  let saveTimer = null;
  let ignoreOwnRemove = false;
  let pendingResolvers = [];
  store.save = function (immediate) {
    setStatus('saving');
    clearTimeout(saveTimer);
    return new Promise((resolve) => {
      pendingResolvers.push(resolve);
      saveTimer = setTimeout(flush, immediate ? 0 : 250);
    });
  };

  async function flush() {
    const resolvers = pendingResolvers; pendingResolvers = [];
    const d = store.data;
    try {
      d.updatedAt = Date.now();
      d._writer = instanceId;
      if (!d.title) d.title = document.title || '';
      if (!d.mods.length && !d.css.length && d.enabled) {
        ignoreOwnRemove = true;
        setTimeout(() => { ignoreOwnRemove = false; }, 1500);
        await storageRemove(store.key);
      } else {
        const payload = {}; payload[store.key] = d;
        const size = JSON.stringify(d).length;
        if (size > 8 * 1024 * 1024) throw new Error('Modifications for this site exceed 8 MB. Remove large images (data URLs) or old changes.');
        await storageSet(payload);
      }
      setStatus('saved', size2(d));
      resolvers.forEach((r) => r(true));
    } catch (e) {
      store.contextValid = chromeOK();
      setStatus('error', e.message || String(e));
      resolvers.forEach((r) => r(false));
    }
  }
  function size2(d) { const kb = JSON.stringify(d).length / 1024; return kb < 1024 ? kb.toFixed(1) + ' KB' : (kb / 1024).toFixed(2) + ' MB'; }

  store.onStatus = function (fn) { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); };
  store.getStatus = () => status;
  store.onExternalChange = function (fn) { listeners.add(fn); return () => listeners.delete(fn); };

  // ---- Mods ---------------------------------------------------------------
  store.getMod = (id) => store.data.mods.find((m) => m.id === id) || null;
  store.findByKey = (key) => store.data.mods.find((m) => m.key === key) || null;
  store.getCss = (id) => store.data.css.find((c) => c.id === id) || null;

  /** Replace (or remove when value === null) a mod by id. Keeps creation order. */
  store.putMod = function (id, value) {
    const i = store.data.mods.findIndex((m) => m.id === id);
    if (value == null) { if (i >= 0) store.data.mods.splice(i, 1); }
    else if (i >= 0) store.data.mods[i] = clone(value);
    else store.data.mods.push(clone(value));
  };
  store.putCss = function (id, value) {
    const i = store.data.css.findIndex((c) => c.id === id);
    if (value == null) { if (i >= 0) store.data.css.splice(i, 1); }
    else if (i >= 0) store.data.css[i] = clone(value);
    else store.data.css.push(clone(value));
  };

  store.currentPath = () => location.pathname;
  store.isActiveScope = function (item) {
    if (!item) return false;
    if (item.scope === 'page') return item.path === store.currentPath();
    return true;
  };
  store.activeMods = function () {
    if (!store.data || !store.data.enabled || !store.settings.globalEnabled) return [];
    return store.data.mods.filter((m) => m.enabled !== false && store.isActiveScope(m));
  };
  store.activeCss = function () {
    if (!store.data || !store.data.enabled || !store.settings.globalEnabled) return [];
    return store.data.css.filter((c) => c.enabled !== false && store.isActiveScope(c));
  };

  store.setSiteEnabled = async function (on) {
    store.data.enabled = !!on;
    await store.save(true);
  };

  store.resetSite = async function () {
    store.data = emptySite();
    await store.save(true);
  };

  store.saveSettings = async function (patch) {
    store.settings = Object.assign({}, store.settings, patch);
    await storageSet({ settings: store.settings });
  };

  // ---- Cross-tab / dashboard sync -------------------------------------------
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.settings) {
        store.settings = Object.assign({}, DEFAULT_SETTINGS, changes.settings.newValue || {});
        listeners.forEach((fn) => fn('settings'));
      }
      if (changes[store.key]) {
        const nv = changes[store.key].newValue;
        if (nv && nv._writer === instanceId) return; // our own write
        if (!nv && ignoreOwnRemove) { ignoreOwnRemove = false; return; }
        store.data = normalize(clone(nv)) || emptySite();
        listeners.forEach((fn) => fn('site'));
      }
    });
  } catch (e) { /* context invalidated */ }

  store.instanceId = instanceId;
  store.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  PE.store = store;
})();
