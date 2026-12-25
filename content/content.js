/* Persistent Inspect Editor — content script bootstrap & message bridge.
 * Runs at document_start so custom CSS and element modifications apply as early
 * as possible (avoiding flash of unstyled/unmodified content).
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (!PE || PE.booted) return;
  PE.booted = true;

  const store = PE.store;
  const applier = PE.applier;
  const observer = PE.observer;
  const editor = PE.editor;

  editor.installGlobalListeners();

  async function init() {
    try {
      await store.load();
    } catch (e) {
      console.warn('[Persistent Inspect Editor] Failed to load saved modifications:', e);
    }
    editor.markReady();

    // Apply custom CSS immediately (works even before <body> exists)
    applier.rebuildCss();

    // Start watching DOM & SPA routes
    observer.start();

    // Apply element modifications now and again once DOM is parsed & fully loaded
    if (document.body) {
      applier.applyAll();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        applier.rebuildCss();
        applier.applyAll();
      }, { once: true });
    }
    window.addEventListener('load', () => {
      applier.rebuildCss();
      applier.applyAll();
    }, { once: true });

    // React to external edits (from Dashboard, Popup, or another tab on the same origin)
    store.onExternalChange((kind) => {
      if (kind === 'settings') {
        applier.resync();
        editor.onSettings();
      } else if (kind === 'site') {
        applier.resync();
        editor.onExternal();
      }
    });

    // React to SPA navigation
    observer.onRoute(() => {
      editor.onExternal();
    });
  }

  init();

  function getStatusPayload() {
    const mods = (store.data && store.data.mods) || [];
    const css = (store.data && store.data.css) || [];
    return {
      ok: true,
      origin: store.origin,
      host: location.host || store.origin,
      path: location.pathname,
      title: document.title || '',
      editorActive: editor.active,
      preview: applier.preview,
      siteEnabled: store.data ? store.data.enabled !== false : true,
      globalEnabled: store.settings.globalEnabled !== false,
      modCount: mods.length,
      cssCount: css.length,
      totalCount: mods.length + css.length,
      appliedCount: applier.appliedCount,
      unresolvedCount: applier.unresolvedList().length
    };
  }

  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return;
      (async () => {
        if (!store.loaded) {
          try { await store.load(); } catch (e) { /* ignore */ }
        }
        switch (msg.type) {
          case 'ping':
            sendResponse(getStatusPayload());
            return;
          case 'getStatus':
            sendResponse(getStatusPayload());
            return;
          case 'toggleEditor':
            editor.toggle({ panel: !!msg.panel, tab: msg.tab });
            sendResponse(getStatusPayload());
            return;
          case 'activateEditor':
            await editor.activate({ panel: !!msg.panel, tab: msg.tab });
            sendResponse(getStatusPayload());
            return;
          case 'deactivateEditor':
            editor.deactivate();
            sendResponse(getStatusPayload());
            return;
          case 'togglePreview':
            editor.setPreview(msg.on != null ? !!msg.on : !applier.preview);
            sendResponse(getStatusPayload());
            return;
          case 'setSiteEnabled':
            await store.setSiteEnabled(!!msg.enabled);
            applier.resync();
            editor.onExternal();
            sendResponse(getStatusPayload());
            return;
          case 'resetSite':
            applier.revertAll();
            await store.resetSite();
            PE.history.clear();
            applier.resync();
            editor.onExternal();
            sendResponse(getStatusPayload());
            return;
          case 'contextInspect':
            editor.selectContextTarget();
            sendResponse(getStatusPayload());
            return;
          default:
            sendResponse({ ok: false, error: 'Unknown message type' });
        }
      })().catch((err) => {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      });
      return true; // keep channel open for async response
    });
  } catch (e) { /* context invalidated */ }
})();
