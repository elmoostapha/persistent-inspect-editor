'use strict';

const CONTENT_FILES = [
  'content/util.js',
  'content/selector.js',
  'content/persistence.js',
  'content/applier.js',
  'content/history.js',
  'content/mutation-observer.js',
  'content/editor-ui.js',
  'content/icons-library.js',
  'content/editor.js',
  'content/content.js'
];

const activeEditors = new Set(); // tabIds currently in visual editing mode

function isRestricted(url) {
  if (!url) return true;
  if (/^(chrome|chrome-extension|edge|about|devtools|view-source|data|javascript):/i.test(url)) return true;
  if (/^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url)) return true;
  return false;
}

function originForUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'file://' + u.pathname;
    return u.origin;
  } catch (e) {
    return '';
  }
}

async function sendOrInject(tabId, msg) {
  const send = () => new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, msg, (res) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(res || null);
    });
  });
  let res = await send();
  if (res && res.ok) return res;
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/styles.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    res = await send();
    return res;
  } catch (e) {
    return null;
  }
}

async function updateBadge(tabId, url) {
  if (!tabId) return;
  if (activeEditors.has(tabId)) {
    chrome.action.setBadgeText({ tabId, text: 'EDIT' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#7c5cff' });
    return;
  }
  if (!url || isRestricted(url)) {
    chrome.action.setBadgeText({ tabId, text: '' });
    return;
  }
  const origin = originForUrl(url);
  if (!origin) {
    chrome.action.setBadgeText({ tabId, text: '' });
    return;
  }
  try {
    const res = await chrome.storage.local.get(['site:' + origin, 'settings']);
    const site = res['site:' + origin];
    const settings = res.settings || {};
    const count = site ? ((site.mods || []).length + (site.css || []).length) : 0;
    if (!count) {
      chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    const paused = settings.globalEnabled === false || (site && site.enabled === false);
    chrome.action.setBadgeText({ tabId, text: count > 99 ? '99+' : String(count) });
    chrome.action.setBadgeBackgroundColor({ tabId, color: paused ? '#767d99' : '#2fd48f' });
  } catch (e) {
    /* ignore */
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'pe-inspect-element',
      title: 'Edit Element with Persistent Editor',
      contexts: ['all']
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'pe-inspect-element' || !tab || !tab.id || isRestricted(tab.url)) return;
  await sendOrInject(tab.id, { type: 'contextInspect' });
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || isRestricted(tab.url)) return;
  if (command === 'toggle-editor') {
    await sendOrInject(tab.id, { type: 'toggleEditor' });
  } else if (command === 'toggle-preview') {
    await sendOrInject(tab.id, { type: 'togglePreview' });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  if (msg.type === 'editorState' && sender.tab && sender.tab.id) {
    if (msg.active) activeEditors.add(sender.tab.id);
    else activeEditors.delete(sender.tab.id);
    updateBadge(sender.tab.id, sender.tab.url);
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'openDashboard') {
    const base = chrome.runtime.getURL('dashboard/dashboard.html');
    const url = msg.origin ? base + '?origin=' + encodeURIComponent(msg.origin) : base;
    chrome.tabs.create({ url });
    sendResponse({ ok: true });
    return;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activeEditors.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') activeEditors.delete(tabId);
  if (changeInfo.status === 'complete' && tab && tab.url) {
    updateBadge(tabId, tab.url);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab) updateBadge(tabId, tab.url);
  } catch (e) { /* tab closed */ }
});

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== 'local') return;
  const tabs = await chrome.tabs.query({ active: true });
  for (const t of tabs) {
    if (t.id && t.url) updateBadge(t.id, t.url);
  }
});
