/* Persistent Inspect Editor — undo/redo history and the single commit() entry point.
 * Every edit is expressed as a list of changes { kind:'mod'|'css', id, before, after }.
 * commit() writes them to the store, re-applies the affected mods, saves, and records history.
 */
(function () {
  'use strict';
  const PE = window.__PE;
  if (PE.history) return;
  const { clone, deepEqual } = PE.util;
  const store = PE.store;

  const MAX = 300;
  const undoStack = [];
  const redoStack = [];
  const listeners = new Set();

  function applyChanges(changes, dir) {
    let cssTouched = false;
    for (const c of changes) {
      const val = dir === 'after' ? c.after : c.before;
      if (c.kind === 'css') { store.putCss(c.id, val); cssTouched = true; }
      else store.putMod(c.id, val);
    }
    // Re-apply affected mods in creation order (inserts before their children edits)
    const modIds = changes.filter((c) => c.kind !== 'css').map((c) => c.id);
    const order = store.data.mods.map((m) => m.id);
    // Reverting must go in reverse order, applying in forward order.
    const sorted = modIds.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b));
    sorted.slice().reverse().forEach((id) => { if (!store.getMod(id)) PE.applier.refresh(id); });
    sorted.forEach((id) => { if (store.getMod(id)) PE.applier.refresh(id); });
    if (cssTouched) PE.applier.rebuildCss();
    if (modIds.length) PE.applier.applyAll();
    return store.save();
  }

  /**
   * @param {Array} changes [{kind, id, before, after}]
   * @param {string} label human readable description
   * @param {object} [opts] { coalesce: string }  — merges rapid edits (e.g. dragging a slider)
   */
  function commit(changes, label, opts) {
    opts = opts || {};
    changes = changes.filter((c) => !deepEqual(c.before, c.after)).map((c) => ({ kind: c.kind || 'mod', id: c.id, before: clone(c.before), after: clone(c.after) }));
    if (!changes.length) return Promise.resolve(false);
    const p = applyChanges(changes, 'after');
    const now = Date.now();
    const last = undoStack[undoStack.length - 1];
    if (opts.coalesce && last && last.coalesce === opts.coalesce && now - last.time < 1500) {
      for (const c of changes) {
        const ex = last.changes.find((x) => x.id === c.id && x.kind === c.kind);
        if (ex) ex.after = c.after; else last.changes.push(c);
      }
      last.changes = last.changes.filter((c) => !deepEqual(c.before, c.after));
      last.time = now;
      if (!last.changes.length) undoStack.pop();
    } else {
      undoStack.push({ label, changes, time: now, coalesce: opts.coalesce || null, url: location.href });
      if (undoStack.length > MAX) undoStack.shift();
    }
    redoStack.length = 0;
    emit();
    return p;
  }

  /** Changes made to the store from outside the history (e.g. another tab) invalidate ids. */
  function undo() {
    const e = undoStack.pop();
    if (!e) return null;
    applyChanges(e.changes.slice().reverse(), 'before');
    redoStack.push(e);
    emit();
    return e;
  }
  function redo() {
    const e = redoStack.pop();
    if (!e) return null;
    applyChanges(e.changes, 'after');
    undoStack.push(e);
    emit();
    return e;
  }
  function clear() { undoStack.length = 0; redoStack.length = 0; emit(); }
  function entries() { return undoStack.slice().reverse(); }

  function emit() { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  PE.history = {
    commit, undo, redo, clear, entries, onChange,
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get undoLabel() { const e = undoStack[undoStack.length - 1]; return e ? e.label : ''; },
    get redoLabel() { const e = redoStack[redoStack.length - 1]; return e ? e.label : ''; }
  };
})();
