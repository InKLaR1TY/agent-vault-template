import { h } from './ui/dom.js';
import { t, setLang } from './ui/i18n.js';
import { openStore } from './ui/idb.js';
import { createClient, GitHubError } from './lib/github.js';
import { createQueue, memoryStore } from './lib/queue.js';
import { loadTags, TAGS_CACHE_KEY } from './lib/tags.js';
import { SETTINGS_KEY, DRAFT_KEY, RECENT_KEY, SHARED_KEY, normalizeSettings, isConfigured, effectiveBase, isLocalHost } from './ui/config.js';
import { emptyDraft, serializeDraft, deserializeDraft, mergeDrafts, hasContent } from './ui/draft.js';
import { sharedToDraft, paramsToShared } from './ui/share.js';
import { parseSetupHash, applySetup } from './lib/setup-link.js';
import { createCaptureView } from './ui/capture-view.js';
import { createQueueView } from './ui/queue-view.js';
import { createSettingsView } from './ui/settings-view.js';

const state = { settings: null, draft: emptyDraft(), tagData: { tags: [], projects: [] }, recent: [], tab: 'capture' };
let store = null;
let queue = null;
let client = null;
let views = {};
let badge = null;
let tabButtons = {};
let kickTimer = 0;
let draftTimer = 0;
let persistent = true;

function showFatal(message) {
  const box = document.getElementById('fatal');
  if (!box) return;
  box.hidden = false;
  box.textContent = message;
}

function applyTheme() {
  const theme = state.settings.theme;
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#121212' : '#ffffff');
}

function buildClient() {
  const s = state.settings;
  client = isConfigured(s) ? createClient({ token: s.token, repo: s.repo, branch: s.branch || 'main', baseUrl: effectiveBase(s, location.hostname) }) : null;
}

function liveClient() {
  if (!client) throw new GitHubError('auth', 'not configured');
  return client;
}

const proxy = {
  commitFiles: (a) => liveClient().commitFiles(a),
  getFile: (p) => liveClient().getFile(p),
  verify: () => liveClient().verify(),
};

async function saveDraftNow() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  try {
    if (hasContent(state.draft)) await store.put(DRAFT_KEY, serializeDraft(state.draft));
    else await store.delete(DRAFT_KEY);
  } catch (e) {
    showFatal(t('fatal.storage', { reason: e.message }));
  }
}

function saveDraftSoon() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraftNow, 300);
}

async function updateBadge(counts) {
  const c = counts || (await queue.counts());
  const pending = c.queued + c.sending + c.error;
  badge.textContent = pending ? String(pending) : '';
  badge.hidden = !pending;
  tabButtons.queue.setAttribute('aria-label', pending ? t('nav.queuePending', { n: pending }) : t('nav.queue'));
  if (state.tab === 'queue') views.queue.refresh();
}

async function scheduleNext() {
  clearTimeout(kickTimer);
  const due = await queue.nextDue();
  if (due === null) return;
  const delay = Math.min(2 ** 30, Math.max(1000, due - Date.now()));
  kickTimer = setTimeout(() => kick(false), delay);
}

async function kick(manual = false) {
  if (!isConfigured(state.settings)) return;
  if (navigator.onLine === false) {
    views.capture.say(t('status.offline'));
    return;
  }
  if (manual) {
    for (const e of await queue.list()) if (e.status === 'error') await queue.retryNow(e.id);
  }
  const r = await queue.process();
  await scheduleNext();
  if (r.sent) views.capture.say(t('status.sentN', { n: r.sent }), 'ok');
  else if (r.failed) {
    const failed = (await queue.list()).filter((e) => e.status === 'error');
    const kind = failed.length ? failed[failed.length - 1].error.kind : 'network';
    views.capture.say(t('err.' + kind), 'error');
  }
}

async function retry(id) {
  if (!isConfigured(state.settings)) {
    views.capture.say(t('queue.notConfigured'), 'error');
    return;
  }
  await queue.retryNow(id);
  await scheduleNext();
  await views.queue.refresh();
}

async function saveSettings(next) {
  state.settings = normalizeSettings(next, navigator.language);
  try {
    await store.put(SETTINGS_KEY, state.settings);
  } catch (e) {
    showFatal(t('fatal.storage', { reason: e.message }));
  }
  setLang(state.settings.uiLang);
  applyTheme();
  buildClient();
  renderAll();
  await views.settings.render();
  if (isConfigured(state.settings)) {
    for (const e of await queue.list()) if (e.status === 'error' && (e.error.kind === 'auth' || e.error.kind === 'notfound')) await queue.retryNow(e.id);
    kick(false);
    refreshTagData();
  }
}

async function refreshTagData() {
  try {
    state.tagData = await loadTags(proxy, store);
  } catch {
    state.tagData = state.tagData || { tags: [], projects: [] };
  }
  views.capture.refreshTags();
}

function show(tab) {
  state.tab = tab;
  for (const [name, view] of Object.entries(views)) view.el.hidden = name !== tab;
  for (const [name, btn] of Object.entries(tabButtons)) {
    if (name === tab) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  if (tab === 'queue') views.queue.refresh();
  views[tab].focus();
  window.scrollTo(0, 0);
}

function renderAll() {
  document.documentElement.lang = state.settings.uiLang;
  document.title = t('app.title');
  for (const [name, btn] of Object.entries(tabButtons)) {
    const label = btn.querySelector('.label');
    label.textContent = t('nav.' + name);
  }
  views.capture.render();
  views.queue.render();
  updateBadge();
}

async function applyShared() {
  const params = new URLSearchParams(location.search);
  let shared = null;
  if (params.get('shared') === '1') {
    try {
      shared = await store.get(SHARED_KEY);
      await store.delete(SHARED_KEY);
    } catch {
      shared = null;
    }
  } else if (params.has('title') || params.has('text') || params.has('url')) {
    shared = paramsToShared(location.search);
  }
  if (shared) {
    state.draft = mergeDrafts(state.draft, sharedToDraft(shared));
    await saveDraftNow();
    views.capture.reloadDraft();
  }
  if (params.has('shared') || params.has('title') || params.has('text') || params.has('url')) history.replaceState(null, '', location.pathname);
}

async function boot() {
  const app = document.getElementById('app');
  try {
    store = await openStore();
  } catch (e) {
    persistent = false;
    store = memoryStore();
  }
  state.settings = normalizeSettings(await store.get(SETTINGS_KEY), navigator.language);
  const apiParam = new URLSearchParams(location.search).get('api');
  if (apiParam && isLocalHost(location.hostname)) {
    state.settings.apiBase = apiParam;
    await store.put(SETTINGS_KEY, state.settings);
  }
  const setupLink = parseSetupHash(location.hash);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (setupLink) {
    state.settings = normalizeSettings(applySetup(state.settings, setupLink), navigator.language);
    await store.put(SETTINGS_KEY, state.settings);
  }
  setLang(state.settings.uiLang);
  applyTheme();
  state.recent = (await store.get(RECENT_KEY)) || [];
  state.draft = deserializeDraft(await store.get(DRAFT_KEY));
  const cached = await store.get(TAGS_CACHE_KEY);
  if (cached) state.tagData = { tags: cached.tags || [], projects: cached.projects || [] };
  buildClient();
  queue = createQueue({ store, client: proxy, onChange: (c) => updateBadge(c) });
  const ctx = {
    state,
    store,
    queue,
    t,
    kick,
    retry,
    saveDraftSoon,
    clearDraft: async () => {
      clearTimeout(draftTimer);
      await store.delete(DRAFT_KEY);
    },
    saveRecent: () => store.put(RECENT_KEY, state.recent),
    saveSettings,
    isConfigured: () => isConfigured(state.settings),
    currentClient: () => proxy,
    tagsChanged: () => views.capture.refreshTags(),
  };
  views = { capture: createCaptureView(ctx), queue: createQueueView(ctx), settings: createSettingsView(ctx) };
  badge = h('span', { class: 'badge', hidden: true, 'aria-hidden': 'true' });
  const tab = (name) => {
    const btn = h('button', { type: 'button', id: 'tab-' + name, class: 'tab', onclick: () => show(name) }, h('span', { class: 'label' }), name === 'queue' ? badge : null);
    tabButtons[name] = btn;
    return btn;
  };
  const nav = h('nav', { class: 'tabs', 'aria-label': 'Main' }, tab('capture'), tab('queue'), tab('settings'));
  app.append(h('main', {}, views.capture.el, views.queue.el, views.settings.el), nav);
  if (!persistent) showFatal(t('fatal.noStorage'));
  renderAll();
  await applyShared();
  show(isConfigured(state.settings) && !setupLink ? 'capture' : 'settings');
  if (setupLink) views.settings.check();
  await queue.init();
  await updateBadge();
  if (isConfigured(state.settings)) {
    refreshTagData();
    kick(false);
  }
  window.addEventListener('online', () => kick(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kick(false);
    else saveDraftNow();
  });
  window.addEventListener('pagehide', saveDraftNow);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js', { type: 'module' });
    } catch (e) {
      console.warn('service worker unavailable');
    }
  }
}

boot().catch((e) => showFatal(`${t('fatal.start')}: ${e && e.message ? e.message : e}`));
