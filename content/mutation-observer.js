/* Persistent Inspect Editor — watches the DOM and URL so saved changes are
 * (re)applied to lazily rendered content and across single-page-app navigation.
 * Self-inflicted mutations are drained so the observer never loops on its own work.
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.observer) return;
  const store = PE.store;

  let mo = null;
  let timer = null;
  let lastRun = 0;
  let lastHref = location.href;
  let routeListeners = new Set();
  const MIN_INTERVAL = 120;

  function schedule() {
    if (timer) return;
    const wait = Math.max(16, MIN_INTERVAL - (Date.now() - lastRun));
    timer = setTimeout(run, wait);
  }

  function run() {
    timer = null;
    lastRun = Date.now();
    checkRoute();
    if (!store.loaded) return;
    PE.applier.applyAll();
  }

  function relevant(records) {
    for (const r of records) {
      const t = r.target;
      if (PE.util.isOwnNode(t)) continue;
      if (r.type === 'childList') {
        // Ignore insertion/removal of our own UI host only
        let own = true;
        r.addedNodes.forEach((n) => { if (!(n.nodeType === 1 && n.tagName === 'PE-EDITOR-ROOT')) own = false; });
        r.removedNodes.forEach((n) => { if (!(n.nodeType === 1 && n.tagName === 'PE-EDITOR-ROOT')) own = false; });
        if (own) continue;
      }
      return true;
    }
    return false;
  }

  function start() {
    if (mo) return;
    mo = new MutationObserver((records) => {
      if (PE.applier.busy) return;
      if (!store.settings.reapplyDynamic) return;
      if (relevant(records)) schedule();
    });
    mo.observe(document, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['style', 'src', 'srcset', 'href', 'class', 'hidden']
    });
    window.addEventListener('popstate', checkRouteSoon);
    window.addEventListener('hashchange', checkRouteSoon);
    try {
      if (window.navigation && window.navigation.addEventListener) {
        window.navigation.addEventListener('navigatesuccess', checkRouteSoon);
      }
    } catch (e) { /* not available */ }
    // Polling fallback catches pushState navigation (content scripts can't patch page history).
    setInterval(() => {
      checkRoute();
      if (store.loaded && PE.applier.unresolvedList().length) schedule();
      else PE.applier.ensureCss();
    }, 1000);
  }

  function checkRouteSoon() { setTimeout(checkRoute, 0); setTimeout(schedule, 50); }

  function checkRoute() {
    if (location.href === lastHref) return;
    const prev = lastHref;
    lastHref = location.href;
    if (!store.loaded) return;
    PE.applier.rebuildCss();   // page-scoped CSS may change
    PE.applier.applyAll();     // reverts page-scoped mods of the previous route, applies new ones
    routeListeners.forEach((fn) => { try { fn(prev, location.href); } catch (e) { console.error(e); } });
  }

  /** Called by the applier after it mutated the DOM: discard our own records. */
  function drain() {
    if (!mo) return;
    const recs = mo.takeRecords();
    // A follow-up pass converges immediately (everything verifies) unless page
    // mutations were interleaved, in which case they get processed.
    if (recs.length && relevant(recs) && PE.applier.unresolvedList().length) schedule();
  }

  function stop() { if (mo) { mo.disconnect(); mo = null; } }
  function onRoute(fn) { routeListeners.add(fn); return () => routeListeners.delete(fn); }

  PE.observer = { start, stop, drain, schedule, onRoute };
})();
