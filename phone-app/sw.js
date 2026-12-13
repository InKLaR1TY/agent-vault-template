import { VERSION } from './version.js';
import { openStore } from './ui/idb.js';

const CACHE = `phone-inbox-${VERSION}`;
const SHARED_KEY = 'cfg:shared';
const PRECACHE = [
  './',
  './index.html',
  './app.js',
  './styles.css',
  './manifest.webmanifest',
  './version.js',
  './lib/github.js',
  './lib/item.js',
  './lib/queue.js',
  './lib/setup-link.js',
  './lib/tags.js',
  './lib/util.js',
  './ui/capture-view.js',
  './ui/config.js',
  './ui/dom.js',
  './ui/draft.js',
  './ui/i18n.js',
  './ui/idb.js',
  './ui/image-math.js',
  './ui/media.js',
  './ui/queue-view.js',
  './ui/settings-view.js',
  './ui/share.js',
  './ui/sketch-geom.js',
  './ui/sketch.js',
  './ui/voice-dialog.js',
  './ui/voice.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('phone-inbox-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

async function handleShare(request) {
  try {
    const form = await request.formData();
    const files = [];
    for (const f of form.getAll('files')) {
      if (f && typeof f === 'object' && typeof f.arrayBuffer === 'function') {
        files.push({ name: f.name || 'file', mime: f.type || '', bytes: new Uint8Array(await f.arrayBuffer()) });
      }
    }
    const field = (name) => (typeof form.get(name) === 'string' ? form.get(name) : '');
    const store = await openStore();
    await store.put(SHARED_KEY, { title: field('title'), text: field('text'), url: field('url'), files, at: Date.now() });
  } catch (e) {
    return Response.redirect(new URL('./?shared=0', self.registration.scope).href, 303);
  }
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = (await cache.match(request, { ignoreSearch: true })) || (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname === new URL('./share-target', self.registration.scope).pathname) {
    event.respondWith(handleShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  event.respondWith(cacheFirst(request));
});
