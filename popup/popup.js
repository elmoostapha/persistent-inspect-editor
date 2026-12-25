'use strict';

const $ = (id) => document.getElementById(id);

let activeTab = null;
let tabStatus = null;
let settings = { theme: 'system', globalEnabled: true };

function isRestrictedUrl(url) {
  if (!url) return true;
  if (/^(chrome|chrome-extension|edge|about|devtools|view-source|data|javascript):/i.test(url)) return true;
  if (/^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url)) return true;
  return false;
}

function getOriginFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'file://' + u.pathname;
    return u.origin;
  } catch (e) {
    return '';
  }
}

function applyTheme(theme) {
  const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('light', !dark);
}

function sendTabMessage(tabId, msg) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, msg, (res) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(res || null);
    });
  });
}

async function ensureInjected(tabId) {
  const ping = await sendTabMessage(tabId, { type: 'ping' });
  if (ping && ping.ok) return ping;
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/styles.css'] });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        'content/util.js', 'content/selector.js', 'content/persistence.js',
        'content/applier.js', 'content/history.js', 'content/mutation-observer.js',
        'content/editor-ui.js', 'content/icons-library.js', 'content/editor.js', 'content/content.js'
      ]
    });
    return await sendTabMessage(tabId, { type: 'getStatus' });
  } catch (e) {
    return null;
  }
}

function renderStatus(st) {
  tabStatus = st;
  if (!st) return;

  $('siteHost').textContent = st.host || st.origin;
  $('siteMeta').textContent = st.unresolvedCount
    ? `${st.appliedCount} applied · ${st.unresolvedCount} element(s) not found`
    : (st.editorActive ? 'Visual editing mode is active' : 'Ready to edit this website');

  $('modCount').textContent = String(st.modCount || 0);
  $('cssCount').textContent = String(st.cssCount || 0);

  const sv = $('statusVal');
  sv.className = 'stat-val';
  if (!st.globalEnabled) {
    sv.textContent = 'Paused';
    sv.classList.add('warn');
  } else if (st.preview) {
    sv.textContent = 'Preview';
    sv.classList.add('warn');
  } else if (!st.siteEnabled) {
    sv.textContent = 'Off';
    sv.classList.add('muted');
  } else {
    sv.textContent = 'Active';
    sv.classList.add('ok');
  }

  $('editToggle').checked = !!st.editorActive;
  $('siteEnabledToggle').checked = !!st.siteEnabled;

  const vBtn = $('visualBtn');
  vBtn.classList.toggle('active', !!st.editorActive);
  $('visualBtnText').textContent = st.editorActive ? 'Exit Visual Editing Mode' : 'Enter Visual Editing Mode';
  $('previewBtnText').textContent = st.preview ? 'Show My Changes' : 'Preview Original';
  $('resetBtn').disabled = (st.totalCount || 0) === 0;
}

function showRestricted(reason, host) {
  $('siteHost').textContent = host || 'Protected page';
  $('siteMeta').textContent = 'Editing unavailable on this page';
  $('editToggle').disabled = true;
  $('mainActions').classList.add('hidden');
  $('statsRow').classList.add('hidden');
  $('restrictedNotice').classList.remove('hidden');
  $('restrictedMsg').textContent = reason;
}

async function init() {
  const stored = await chrome.storage.local.get(['settings']);
  settings = Object.assign({ theme: 'system', globalEnabled: true }, stored.settings || {});
  applyTheme(settings.theme);

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tabs[0] || null;
  if (!activeTab || !activeTab.url) {
    showRestricted('No active web page detected.', 'No active tab');
    return;
  }

  if (isRestrictedUrl(activeTab.url)) {
    let host = 'Browser page';
    try { host = new URL(activeTab.url).host || new URL(activeTab.url).protocol; } catch (e) { /* ignore */ }
    showRestricted('Chrome blocks extensions from modifying internal browser pages (chrome://), extension pages, and the Chrome Web Store.', host);
    return;
  }

  const st = await ensureInjected(activeTab.id);
  if (!st || !st.ok) {
    const origin = getOriginFromUrl(activeTab.url);
    const data = origin ? (await chrome.storage.local.get(['site:' + origin]))['site:' + origin] : null;
    if (activeTab.url.startsWith('file://')) {
      showRestricted('To edit local file:// pages, enable "Allow access to file URLs" in Chrome\'s extension details page, then reload the tab.', origin);
    } else {
      showRestricted('Could not connect to this page. Try refreshing the tab and opening the popup again.', origin || 'Page unavailable');
    }
    if (data) {
      $('statsRow').classList.remove('hidden');
      $('modCount').textContent = String((data.mods || []).length);
      $('cssCount').textContent = String((data.css || []).length);
    }
    return;
  }

  renderStatus(st);
}

// Event handlers
$('editToggle').addEventListener('change', async (e) => {
  if (!activeTab) return;
  const msg = e.target.checked ? { type: 'activateEditor' } : { type: 'deactivateEditor' };
  const st = await sendTabMessage(activeTab.id, msg);
  if (st) {
    renderStatus(st);
    if (e.target.checked) window.close();
  }
});

$('visualBtn').addEventListener('click', async () => {
  if (!activeTab) return;
  const entering = !(tabStatus && tabStatus.editorActive);
  const st = await sendTabMessage(activeTab.id, entering ? { type: 'activateEditor' } : { type: 'deactivateEditor' });
  if (st) {
    renderStatus(st);
    if (entering) window.close();
  }
});

$('advancedBtn').addEventListener('click', async () => {
  if (!activeTab) return;
  await sendTabMessage(activeTab.id, { type: 'activateEditor', panel: true, tab: 'html' });
  window.close();
});

$('cssBtn').addEventListener('click', async () => {
  if (!activeTab) return;
  await sendTabMessage(activeTab.id, { type: 'activateEditor', panel: true, tab: 'css' });
  window.close();
});

$('siteEnabledToggle').addEventListener('change', async (e) => {
  if (!activeTab) return;
  const st = await sendTabMessage(activeTab.id, { type: 'setSiteEnabled', enabled: e.target.checked });
  if (st) renderStatus(st);
});

$('previewBtn').addEventListener('click', async () => {
  if (!activeTab) return;
  const st = await sendTabMessage(activeTab.id, { type: 'togglePreview' });
  if (st) renderStatus(st);
});

$('resetBtn').addEventListener('click', () => {
  if (!tabStatus || !tabStatus.totalCount) return;
  $('confirmText').textContent = `Permanently delete all ${tabStatus.totalCount} saved change(s) for ${tabStatus.host}?`;
  $('confirmBox').classList.remove('hidden');
});

$('cancelResetBtn').addEventListener('click', () => {
  $('confirmBox').classList.add('hidden');
});

$('confirmResetBtn').addEventListener('click', async () => {
  if (!activeTab) return;
  $('confirmBox').classList.add('hidden');
  const st = await sendTabMessage(activeTab.id, { type: 'resetSite' });
  if (st) renderStatus(st);
});

function openDashboard(tab, origin) {
  const base = chrome.runtime.getURL('dashboard/dashboard.html');
  const params = new URLSearchParams();
  if (origin) params.set('origin', origin);
  if (tab) params.set('tab', tab);
  const qs = params.toString();
  chrome.tabs.create({ url: qs ? base + '?' + qs : base });
  window.close();
}

$('dashboardBtn').addEventListener('click', () => openDashboard('', tabStatus && tabStatus.origin));
$('settingsBtn').addEventListener('click', () => openDashboard('settings', ''));

$('themeBtn').addEventListener('click', async () => {
  const isLight = document.body.classList.contains('light');
  const next = isLight ? 'dark' : 'light';
  settings.theme = next;
  applyTheme(next);
  await chrome.storage.local.set({ settings });
});

init();
