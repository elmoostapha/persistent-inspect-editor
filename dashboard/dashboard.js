'use strict';

const $ = (id) => document.getElementById(id);

const DEFAULT_SETTINGS = {
  theme: 'system',
  defaultScope: 'site',
  globalEnabled: true,
  reapplyDynamic: true,
  toolbarLabels: false,
  showUnresolvedToast: true
};

let sites = {};       // origin -> siteData
let settings = Object.assign({}, DEFAULT_SETTINGS);
let selectedOrigin = null;
let searchQuery = '';

function escapeHTML(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function displayHost(origin) {
  try {
    if (origin.startsWith('file://')) return origin;
    return new URL(origin).host || origin;
  } catch (e) {
    return origin;
  }
}

function applyTheme() {
  const t = settings.theme;
  const dark = t === 'dark' || (t !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('light', !dark);
}

function toast(msg, kind) {
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => { el.remove(); }, kind === 'err' ? 5000 : 2800);
}

// Sanitization for imported backups (never trust external JSON)
const BLOCKED_TAGS = new Set(['SCRIPT', 'NOSCRIPT', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'BASE', 'META', 'LINK', 'STYLE', 'TEMPLATE', 'PORTAL']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'cite', 'data', 'ping', 'srcset']);

function isSafeUrl(value) {
  const v = String(value || '').replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
  if (v.startsWith('javascript:') || v.startsWith('vbscript:')) return false;
  if (v.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp|x-icon)[;,]/.test(v)) return false;
  return true;
}

function isSafeAttribute(name, value) {
  const n = String(name || '').trim().toLowerCase();
  if (!n || !/^[a-z_:][-a-z0-9_:.]*$/.test(n)) return false;
  if (n.startsWith('on') || n === 'srcdoc' || n === 'is' || n.startsWith('data-pe-')) return false;
  if (URL_ATTRS.has(n) && value != null) return isSafeUrl(value);
  if (n === 'style' && /expression\s*\(|javascript:/i.test(String(value || ''))) return false;
  return true;
}

function sanitizeHTML(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const stack = [doc.body];
  while (stack.length) {
    const node = stack.pop();
    for (const child of Array.from(node.children || [])) {
      if (BLOCKED_TAGS.has(child.tagName.toUpperCase())) { child.remove(); continue; }
      for (const a of Array.from(child.attributes)) {
        if (!isSafeAttribute(a.name, a.value)) child.removeAttribute(a.name);
      }
      stack.push(child);
    }
  }
  return doc.body.innerHTML;
}

function sanitizeMod(m) {
  if (!m || typeof m !== 'object' || !m.id || !m.type || !m.target || !m.data) return null;
  const copy = JSON.parse(JSON.stringify(m));
  if (copy.type === 'content' && copy.data.html != null) copy.data.html = sanitizeHTML(copy.data.html);
  if (copy.type === 'insert' && copy.data.html != null) copy.data.html = sanitizeHTML(copy.data.html);
  if (copy.type === 'attr' && copy.data.value != null && !isSafeAttribute(copy.data.name, copy.data.value)) return null;
  if (copy.type === 'image' && !isSafeUrl(copy.data.src)) return null;
  if (copy.type === 'icon' && copy.data.body != null) copy.data.body = sanitizeHTML(copy.data.body);
  return copy;
}

// ======================================================================
// Data loading & saving
// ======================================================================
async function loadAll() {
  const all = await chrome.storage.local.get(null);
  settings = Object.assign({}, DEFAULT_SETTINGS, all.settings || {});
  applyTheme();

  sites = {};
  let totalMods = 0;
  for (const key of Object.keys(all)) {
    if (!key.startsWith('site:')) continue;
    const origin = key.slice(5);
    const d = all[key];
    if (!d || typeof d !== 'object') continue;
    d.origin = d.origin || origin;
    d.mods = Array.isArray(d.mods) ? d.mods : [];
    d.css = Array.isArray(d.css) ? d.css : [];
    if (d.enabled === undefined) d.enabled = true;
    sites[origin] = d;
    totalMods += d.mods.length + d.css.length;
  }

  const origins = Object.keys(sites);
  $('sitesCountBadge').textContent = String(origins.length);
  const bytes = JSON.stringify(all).length;
  $('storageUsed').textContent = formatBytes(bytes);
  $('storageSummary').textContent = `${origins.length} website${origins.length === 1 ? '' : 's'} · ${totalMods} saved change${totalMods === 1 ? '' : 's'}`;

  if (selectedOrigin && !sites[selectedOrigin]) selectedOrigin = null;
  if (!selectedOrigin && origins.length) selectedOrigin = sortedOrigins()[0];

  renderSiteList();
  renderSiteDetail();
  renderSettings();
}

function sortedOrigins() {
  return Object.keys(sites).sort((a, b) => (sites[b].updatedAt || 0) - (sites[a].updatedAt || 0));
}

async function saveSite(origin) {
  const d = sites[origin];
  if (!d) return;
  d.updatedAt = Date.now();
  delete d._writer;
  if (!d.mods.length && !d.css.length && d.enabled) {
    await chrome.storage.local.remove('site:' + origin);
    delete sites[origin];
    if (selectedOrigin === origin) selectedOrigin = null;
  } else {
    await chrome.storage.local.set({ ['site:' + origin]: d });
  }
  await loadAll();
}

// ======================================================================
// Rendering: Sites list & detail
// ======================================================================
function renderSiteList() {
  const list = $('siteList');
  list.textContent = '';
  const q = searchQuery.toLowerCase();
  const origins = sortedOrigins().filter((o) => !q || o.toLowerCase().includes(q) || (sites[o].title || '').toLowerCase().includes(q));

  if (!origins.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<h3>No customized websites</h3><p>Open any website, click the Persistent Editor extension icon, and start editing.</p>';
    list.appendChild(empty);
    return;
  }

  for (const origin of origins) {
    const d = sites[origin];
    const count = d.mods.length + d.css.length;
    const item = document.createElement('div');
    item.className = 'site-item' + (origin === selectedOrigin ? ' selected' : '') + (!d.enabled ? ' disabled' : '');
    item.innerHTML = `
      <div class="site-item-top">
        <div class="site-item-host" title="${escapeHTML(origin)}">${escapeHTML(displayHost(origin))}</div>
        <span class="pill ${d.enabled ? 'ok' : 'off'}">${d.enabled ? count + ' change' + (count === 1 ? '' : 's') : 'Paused'}</span>
      </div>
      <div class="site-item-meta">
        <span>${d.mods.length} edits · ${d.css.length} CSS</span>
        <span>${d.updatedAt ? new Date(d.updatedAt).toLocaleDateString() : ''}</span>
      </div>
    `;
    item.addEventListener('click', () => {
      selectedOrigin = origin;
      renderSiteList();
      renderSiteDetail();
    });
    list.appendChild(item);
  }
}

function describeMod(m) {
  const d = m.data || {};
  switch (m.type) {
    case 'style': return { title: `Style: ${d.prop}`, value: d.value };
    case 'content': return { title: 'Text / HTML content', value: d.text != null ? d.text : String(d.html || '').replace(/<[^>]+>/g, ' ') };
    case 'attr': return { title: `Attribute: ${d.name}`, value: d.value == null ? '(removed)' : d.value };
    case 'image': return { title: 'Image source', value: d.src || '' };
    case 'icon': return { title: 'Icon swap', value: d.iconId || 'Custom icon' };
    case 'iconColor': return { title: 'Icon color', value: d.color || '' };
    case 'hide': return { title: 'Hide element', value: 'display: none !important' };
    case 'delete': return { title: 'Delete element', value: 'Removed from view' };
    case 'insert': return { title: d.kind === 'duplicate' ? 'Duplicate element' : 'Insert HTML', value: String(d.html || '').slice(0, 120) };
    case 'move': return { title: 'Move element', value: `${d.position || 'afterend'} ${d.anchor && d.anchor.sel ? d.anchor.sel : ''}` };
    default: return { title: m.label || m.type, value: JSON.stringify(d) };
  }
}

function renderSiteDetail() {
  const box = $('siteDetail');
  if (!selectedOrigin || !sites[selectedOrigin]) {
    box.innerHTML = `
      <div class="empty-state">
        <div class="empty-ic">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        </div>
        <h3>Select a website</h3>
        <p>Choose a website on the left to inspect or edit its saved modifications.</p>
      </div>`;
    return;
  }

  const origin = selectedOrigin;
  const d = sites[origin];
  box.textContent = '';

  const head = document.createElement('div');
  head.className = 'detail-head';
  head.innerHTML = `
    <div>
      <h2 class="detail-title">${escapeHTML(displayHost(origin))}</h2>
      <div class="muted mono">${escapeHTML(origin)} · ${formatBytes(JSON.stringify(d).length)}</div>
    </div>
    <div class="detail-actions">
      <label class="switch" title="Enable or temporarily pause modifications for this site">
        <input type="checkbox" id="detailEnabled" ${d.enabled ? 'checked' : ''}>
        <span></span>
      </label>
      <button class="btn sm" id="openSiteBtn">Open Site</button>
      <button class="btn sm" id="exportSiteBtn">Export JSON</button>
      <button class="btn sm danger" id="resetSiteBtn">Reset Site</button>
    </div>
  `;
  box.appendChild(head);

  head.querySelector('#detailEnabled').addEventListener('change', async (e) => {
    d.enabled = e.target.checked;
    await saveSite(origin);
    toast(d.enabled ? 'Enabled modifications for ' + displayHost(origin) : 'Paused modifications for ' + displayHost(origin), 'ok');
  });
  head.querySelector('#openSiteBtn').addEventListener('click', () => {
    if (/^https?:\/\//i.test(origin)) chrome.tabs.create({ url: origin });
    else toast('Cannot open non-HTTP origin automatically.', 'err');
  });
  head.querySelector('#exportSiteBtn').addEventListener('click', () => exportSites({ [origin]: d }, `persistent-editor-${displayHost(origin).replace(/[^a-z0-9.-]/gi, '_')}.json`));
  head.querySelector('#resetSiteBtn').addEventListener('click', async () => {
    const ok = await confirmModal('Reset website?', `Permanently delete all ${d.mods.length} element edit(s) and ${d.css.length} CSS rule(s) for ${displayHost(origin)}?`, 'Reset Website');
    if (!ok) return;
    await chrome.storage.local.remove('site:' + origin);
    toast('Reset ' + displayHost(origin), 'ok');
    await loadAll();
  });

  // Element modifications
  const sec1 = document.createElement('div');
  sec1.className = 'section-title';
  sec1.textContent = `Element Modifications (${d.mods.length})`;
  box.appendChild(sec1);

  if (!d.mods.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No element modifications saved for this website.';
    box.appendChild(p);
  } else {
    const list = document.createElement('div');
    list.className = 'mod-list';
    d.mods.forEach((m) => {
      const info = describeMod(m);
      const card = document.createElement('div');
      card.className = 'mod-card' + (m.enabled === false ? ' off' : '');
      card.innerHTML = `
        <span class="mod-type">${escapeHTML(m.type)}</span>
        <div class="mod-main">
          <div class="mod-title">${escapeHTML(info.title)}${m.scope === 'page' ? ` <span class="muted">· ${escapeHTML(m.path || '/')}</span>` : ''}</div>
          <div class="mod-val mono" title="${escapeHTML(info.value)}">${escapeHTML(String(info.value).slice(0, 140))}</div>
          <div class="mod-sel mono" title="${escapeHTML(m.target && m.target.sel)}">${escapeHTML(m.target && m.target.sel ? m.target.sel : '')}</div>
        </div>
        <div class="mod-acts">
          <button class="btn sm edit-btn">Edit</button>
          <label class="switch" title="Enable/disable this modification">
            <input type="checkbox" class="toggle-mod" ${m.enabled !== false ? 'checked' : ''}>
            <span></span>
          </label>
          <button class="btn sm danger del-btn">Delete</button>
        </div>
      `;
      card.querySelector('.toggle-mod').addEventListener('change', async (e) => {
        m.enabled = e.target.checked;
        m.updatedAt = Date.now();
        await saveSite(origin);
      });
      card.querySelector('.edit-btn').addEventListener('click', () => editModModal(origin, m));
      card.querySelector('.del-btn').addEventListener('click', async () => {
        const ok = await confirmModal('Delete modification?', `Remove "${info.title}" from ${displayHost(origin)}?`, 'Delete');
        if (!ok) return;
        d.mods = d.mods.filter((x) => x.id !== m.id);
        await saveSite(origin);
        toast('Modification deleted', 'ok');
      });
      list.appendChild(card);
    });
    box.appendChild(list);
  }

  // Custom CSS rules
  const sec2 = document.createElement('div');
  sec2.className = 'section-title';
  sec2.textContent = `Custom CSS Rules (${d.css.length})`;
  box.appendChild(sec2);

  if (!d.css.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No custom CSS rules saved for this website.';
    box.appendChild(p);
  } else {
    d.css.forEach((c) => {
      const card = document.createElement('div');
      card.className = 'css-card' + (c.enabled === false ? ' off' : '');
      card.innerHTML = `
        <div class="css-card-head">
          <div>
            <strong>${escapeHTML(c.name || 'Custom CSS')}</strong>
            <span class="muted"> · ${c.scope === 'page' ? 'Page ' + escapeHTML(c.path || '/') : 'Whole site'}${c.important !== false ? ' · !important' : ''}</span>
          </div>
          <div class="mod-acts">
            <button class="btn sm edit-css-btn">Edit CSS</button>
            <label class="switch">
              <input type="checkbox" class="toggle-css" ${c.enabled !== false ? 'checked' : ''}>
              <span></span>
            </label>
            <button class="btn sm danger del-css-btn">Delete</button>
          </div>
        </div>
        <pre class="css-code mono">${escapeHTML(c.css || '')}</pre>
      `;
      card.querySelector('.toggle-css').addEventListener('change', async (e) => {
        c.enabled = e.target.checked;
        c.updatedAt = Date.now();
        await saveSite(origin);
      });
      card.querySelector('.edit-css-btn').addEventListener('click', () => editCssModal(origin, c));
      card.querySelector('.del-css-btn').addEventListener('click', async () => {
        const ok = await confirmModal('Delete CSS rule?', `Remove "${c.name || 'Custom CSS'}" from ${displayHost(origin)}?`, 'Delete');
        if (!ok) return;
        d.css = d.css.filter((x) => x.id !== c.id);
        await saveSite(origin);
        toast('CSS rule deleted', 'ok');
      });
      box.appendChild(card);
    });
  }
}

// ======================================================================
// Modals
// ======================================================================
function openModal(title, desc, bodyEl, actions) {
  $('modalTitle').textContent = title;
  $('modalDesc').textContent = desc || '';
  const body = $('modalBody');
  body.textContent = '';
  if (bodyEl) body.appendChild(bodyEl);
  const acts = $('modalActs');
  acts.textContent = '';
  actions.forEach((a) => {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || '');
    b.textContent = a.label;
    b.addEventListener('click', a.onClick);
    acts.appendChild(b);
  });
  $('modalBg').classList.remove('hidden');
}

function closeModal() { $('modalBg').classList.add('hidden'); }
$('modalBg').addEventListener('click', (e) => { if (e.target === $('modalBg')) closeModal(); });

function confirmModal(title, desc, okLabel) {
  return new Promise((resolve) => {
    openModal(title, desc, null, [
      { label: 'Cancel', onClick: () => { closeModal(); resolve(false); } },
      { label: okLabel || 'Confirm', cls: 'danger-fill', onClick: () => { closeModal(); resolve(true); } }
    ]);
  });
}

function editModModal(origin, m) {
  const wrap = document.createElement('div');
  const editableVal = m.type === 'style' || m.type === 'attr' || m.type === 'content' || m.type === 'image' || m.type === 'insert';
  const curVal = m.type === 'style' ? m.data.value
    : m.type === 'attr' ? (m.data.value || '')
    : m.type === 'image' ? (m.data.src || '')
    : m.type === 'insert' ? (m.data.html || '')
    : (m.data.text != null ? m.data.text : (m.data.html || ''));

  wrap.innerHTML = `
    <label class="fld">CSS Selector</label>
    <input class="inp mono" id="edSel" value="${escapeHTML(m.target && m.target.sel ? m.target.sel : '')}" style="width:100%">
    <label class="fld">Scope</label>
    <select class="sel" id="edScope" style="width:100%">
      <option value="site" ${m.scope !== 'page' ? 'selected' : ''}>Whole website</option>
      <option value="page" ${m.scope === 'page' ? 'selected' : ''}>Page path (${escapeHTML(m.path || '/')})</option>
    </select>
    ${editableVal ? `<label class="fld">Value</label><textarea class="ta mono" id="edVal" rows="5">${escapeHTML(curVal)}</textarea>` : ''}
  `;

  openModal('Edit Modification', `${m.type.toUpperCase()} on ${displayHost(origin)}`, wrap, [
    { label: 'Cancel', onClick: closeModal },
    {
      label: 'Save Changes', cls: 'primary', onClick: async () => {
        const newSel = wrap.querySelector('#edSel').value.trim();
        if (newSel && m.target) m.target.sel = newSel;
        m.scope = wrap.querySelector('#edScope').value;
        if (editableVal) {
          const val = wrap.querySelector('#edVal').value;
          if (m.type === 'style') m.data.value = val.trim();
          else if (m.type === 'attr') {
            if (!isSafeAttribute(m.data.name, val)) { toast('Blocked unsafe attribute value.', 'err'); return; }
            m.data.value = val;
          } else if (m.type === 'image') {
            if (!isSafeUrl(val.trim())) { toast('Blocked unsafe image URL.', 'err'); return; }
            m.data.src = val.trim();
          } else if (m.type === 'insert') {
            m.data.html = sanitizeHTML(val);
          } else if (m.data.text != null) {
            m.data.text = val;
          } else {
            m.data.html = sanitizeHTML(val);
          }
        }
        m.updatedAt = Date.now();
        closeModal();
        await saveSite(origin);
        toast('Modification updated', 'ok');
      }
    }
  ]);
}

function editCssModal(origin, c) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <label class="fld">Rule Name</label>
    <input class="inp" id="edCssName" value="${escapeHTML(c.name || '')}" style="width:100%">
    <label class="fld">CSS Code</label>
    <textarea class="ta mono" id="edCssCode" rows="10">${escapeHTML(c.css || '')}</textarea>
  `;
  openModal('Edit Custom CSS', displayHost(origin), wrap, [
    { label: 'Cancel', onClick: closeModal },
    {
      label: 'Save CSS', cls: 'primary', onClick: async () => {
        c.name = wrap.querySelector('#edCssName').value.trim() || 'Custom CSS';
        c.css = wrap.querySelector('#edCssCode').value;
        c.updatedAt = Date.now();
        closeModal();
        await saveSite(origin);
        toast('Custom CSS updated', 'ok');
      }
    }
  ]);
}

// ======================================================================
// Export / Import
// ======================================================================
function buildExportPayload(siteMap) {
  return {
    app: 'Persistent Inspect Editor',
    version: 1,
    exportedAt: new Date().toISOString(),
    sites: siteMap
  };
}

function exportSites(siteMap, filename) {
  const json = JSON.stringify(buildExportPayload(siteMap), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Exported ' + Object.keys(siteMap).length + ' website(s)', 'ok');
}

async function importJsonText(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { toast('Invalid JSON: ' + e.message, 'err'); return; }
  const incoming = parsed && parsed.sites && typeof parsed.sites === 'object' ? parsed.sites : null;
  if (!incoming) { toast('Unrecognized backup format (missing "sites" object).', 'err'); return; }

  const mode = document.querySelector('input[name="importMode"]:checked').value;
  let importedSites = 0, importedItems = 0;
  const toWrite = {};

  for (const origin of Object.keys(incoming)) {
    const src = incoming[origin];
    if (!src || typeof src !== 'object') continue;
    const cleanMods = (Array.isArray(src.mods) ? src.mods : []).map(sanitizeMod).filter(Boolean);
    const cleanCss = (Array.isArray(src.css) ? src.css : []).filter((c) => c && c.id && typeof c.css === 'string');

    if (mode === 'merge' && sites[origin]) {
      const existing = JSON.parse(JSON.stringify(sites[origin]));
      const modMap = new Map(existing.mods.map((m) => [m.id, m]));
      cleanMods.forEach((m) => modMap.set(m.id, m));
      const cssMap = new Map(existing.css.map((c) => [c.id, c]));
      cleanCss.forEach((c) => cssMap.set(c.id, c));
      existing.mods = Array.from(modMap.values());
      existing.css = Array.from(cssMap.values());
      existing.updatedAt = Date.now();
      toWrite['site:' + origin] = existing;
    } else {
      toWrite['site:' + origin] = {
        v: 1,
        origin,
        enabled: src.enabled !== false,
        title: src.title || '',
        createdAt: src.createdAt || Date.now(),
        updatedAt: Date.now(),
        mods: cleanMods,
        css: cleanCss
      };
    }
    importedSites++;
    importedItems += cleanMods.length + cleanCss.length;
  }

  if (!importedSites) { toast('No valid websites found in that JSON file.', 'err'); return; }
  await chrome.storage.local.set(toWrite);
  await loadAll();
  toast(`Imported ${importedItems} change(s) across ${importedSites} website(s)`, 'ok');
}

// ======================================================================
// Settings
// ======================================================================
function renderSettings() {
  $('setGlobalEnabled').checked = settings.globalEnabled !== false;
  $('setTheme').value = settings.theme || 'system';
  $('setDefaultScope').value = settings.defaultScope || 'site';
  $('setReapplyDynamic').checked = settings.reapplyDynamic !== false;
  $('setToolbarLabels').checked = !!settings.toolbarLabels;
}

async function updateSettings(patch) {
  settings = Object.assign({}, settings, patch);
  applyTheme();
  await chrome.storage.local.set({ settings });
  toast('Settings saved', 'ok');
}

// ======================================================================
// Navigation & event wiring
// ======================================================================
function switchView(view) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + view));
}

document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
$('siteSearch').addEventListener('input', (e) => { searchQuery = e.target.value; renderSiteList(); });

$('quickExportAllBtn').addEventListener('click', () => exportSites(sites, `persistent-editor-backup-${new Date().toISOString().slice(0, 10)}.json`));
$('exportAllBtn').addEventListener('click', () => exportSites(sites, `persistent-editor-backup-${new Date().toISOString().slice(0, 10)}.json`));
$('copyAllBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(buildExportPayload(sites), null, 2));
    toast('Copied backup JSON to clipboard', 'ok');
  } catch (e) { toast('Clipboard copy failed', 'err'); }
});

$('importFileBtn').addEventListener('click', () => $('importFileInput').click());
$('importFileInput').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => importJsonText(String(r.result));
  r.readAsText(f);
  e.target.value = '';
});
$('importPasteBtn').addEventListener('click', () => {
  const txt = $('importPaste').value.trim();
  if (!txt) { toast('Paste exported JSON first.', 'err'); return; }
  importJsonText(txt);
});

$('setGlobalEnabled').addEventListener('change', (e) => updateSettings({ globalEnabled: e.target.checked }));
$('setTheme').addEventListener('change', (e) => updateSettings({ theme: e.target.value }));
$('setDefaultScope').addEventListener('change', (e) => updateSettings({ defaultScope: e.target.value }));
$('setReapplyDynamic').addEventListener('change', (e) => updateSettings({ reapplyDynamic: e.target.checked }));
$('setToolbarLabels').addEventListener('change', (e) => updateSettings({ toolbarLabels: e.target.checked }));

$('resetAllBtn').addEventListener('click', async () => {
  const count = Object.keys(sites).length;
  if (!count) { toast('No saved website data to delete.', 'ok'); return; }
  const ok = await confirmModal('Delete ALL saved data?', `This will permanently erase all saved modifications across all ${count} website(s). Export a backup first if you want to keep a copy.`, 'Delete Everything');
  if (!ok) return;
  const keys = Object.keys(sites).map((o) => 'site:' + o);
  await chrome.storage.local.remove(keys);
  toast('All website modifications deleted', 'ok');
  await loadAll();
});

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') loadAll();
});

// Handle query params (?origin=...&tab=settings)
const params = new URLSearchParams(location.search);
if (params.get('origin')) selectedOrigin = params.get('origin');
if (params.get('tab') && ['sites', 'backup', 'settings'].includes(params.get('tab'))) switchView(params.get('tab'));

loadAll();
