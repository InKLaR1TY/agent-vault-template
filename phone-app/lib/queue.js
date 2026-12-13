import { utf8Decode } from './util.js';

export const WARN_BYTES = 20 * 1024 * 1024;
export const MAX_BYTES = 25 * 1024 * 1024;
export const BACKOFF_MIN_MS = 2000;
export const BACKOFF_MAX_MS = 10 * 60 * 1000;

const PREFIX = 'item:';
const STOP_KINDS = new Set(['auth', 'toolarge', 'notfound']);
const BREAK_KINDS = new Set(['auth', 'network', 'ratelimit', 'notfound']);

export function memoryStore() {
  const map = new Map();
  return {
    async put(key, value) {
      map.set(key, structuredClone(value));
    },
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : undefined;
    },
    async delete(key) {
      map.delete(key);
    },
    async list() {
      return [...map.keys()];
    },
  };
}

export function backoffMs(attempts) {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** Math.max(0, attempts - 1));
}

function sizeOf(files) {
  let n = 0;
  for (const f of files) n += typeof f.content === 'string' ? new TextEncoder().encode(f.content).length : f.content.length;
  return n;
}

function attachmentBytes(files) {
  let n = 0;
  for (const f of files) if (typeof f.content !== 'string') n += f.content.length;
  return n;
}

function previewOf(files) {
  const md = files.find((f) => f.path.endsWith('/item.md'));
  if (!md) return '';
  const text = typeof md.content === 'string' ? md.content : utf8Decode(md.content);
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
  return body.slice(0, 120);
}

function strip(entry) {
  const { files, ...rest } = entry;
  return rest;
}

export function createQueue({ store, client, onChange = () => {}, now = () => Date.now() } = {}) {
  let ready = null;
  let running = null;

  function init() {
    if (!ready) {
      ready = (async () => {
        for (const key of await store.list()) {
          if (!key.startsWith(PREFIX)) continue;
          const entry = await store.get(key);
          if (entry && entry.status === 'sending') {
            entry.status = 'queued';
            entry.nextAttempt = 0;
            await store.put(key, entry);
          }
        }
      })();
    }
    return ready;
  }

  async function load(id) {
    return store.get(PREFIX + id);
  }

  async function save(entry) {
    await store.put(PREFIX + entry.id, entry);
    onChange(await counts());
  }

  async function all() {
    await init();
    const out = [];
    for (const key of await store.list()) {
      if (!key.startsWith(PREFIX)) continue;
      const entry = await store.get(key);
      if (entry) out.push(entry);
    }
    return out.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  }

  async function add(item) {
    await init();
    const bytes = attachmentBytes(item.files);
    if (bytes > MAX_BYTES) {
      const e = new Error(`attachments are ${bytes} bytes, the limit is ${MAX_BYTES}`);
      e.kind = 'toolarge';
      throw e;
    }
    const entry = {
      id: item.id,
      folder: item.folder,
      files: item.files,
      fileNames: item.files.map((f) => f.path.slice(item.folder.length)),
      preview: previewOf(item.files),
      size: sizeOf(item.files),
      warning: bytes > WARN_BYTES ? 'large' : null,
      status: 'queued',
      attempts: 0,
      error: null,
      nextAttempt: 0,
      createdAt: now(),
      sentAt: null,
      commit: null,
    };
    await save(entry);
    return strip(entry);
  }

  async function sendOne(entry) {
    entry.status = 'sending';
    await save(entry);
    try {
      const result = await client.commitFiles({ message: `inbox: ${entry.id}`, files: entry.files });
      entry.status = 'sent';
      entry.error = null;
      entry.nextAttempt = null;
      entry.sentAt = now();
      entry.commit = result && result.sha ? result.sha : null;
      entry.files = [];
      await save(entry);
      return null;
    } catch (e) {
      const kind = e && e.kind ? e.kind : 'network';
      entry.status = 'error';
      entry.attempts += 1;
      entry.error = { kind, message: String(e && e.message ? e.message : e) };
      if (STOP_KINDS.has(kind)) entry.nextAttempt = null;
      else if (kind === 'ratelimit' && e.retryAfterMs) entry.nextAttempt = now() + Math.max(e.retryAfterMs, backoffMs(entry.attempts));
      else entry.nextAttempt = now() + backoffMs(entry.attempts);
      await save(entry);
      return kind;
    }
  }

  async function runProcess() {
    const result = { sent: 0, failed: 0 };
    for (const entry of await all()) {
      if (entry.status !== 'queued' && entry.status !== 'error') continue;
      if (entry.nextAttempt === null || entry.nextAttempt > now()) continue;
      const failure = await sendOne(entry);
      if (failure === null) result.sent++;
      else {
        result.failed++;
        if (BREAK_KINDS.has(failure)) break;
      }
    }
    return result;
  }

  function process() {
    if (!running) {
      running = runProcess().finally(() => {
        running = null;
      });
    }
    return running;
  }

  async function retryNow(id) {
    await init();
    const entry = await load(id);
    if (!entry || entry.status === 'sent' || entry.status === 'sending') return null;
    entry.status = 'queued';
    entry.nextAttempt = 0;
    await save(entry);
    await process();
    return strip((await load(id)) || entry);
  }

  async function remove(id) {
    await init();
    await store.delete(PREFIX + id);
    onChange(await counts());
  }

  async function clearSent() {
    for (const entry of await all()) if (entry.status === 'sent') await store.delete(PREFIX + entry.id);
    onChange(await counts());
  }

  async function list() {
    return (await all()).map(strip);
  }

  async function get(id) {
    await init();
    return load(id);
  }

  async function counts() {
    await init();
    const c = { queued: 0, sending: 0, sent: 0, error: 0, total: 0 };
    for (const key of await store.list()) {
      if (!key.startsWith(PREFIX)) continue;
      const entry = await store.get(key);
      if (!entry) continue;
      c[entry.status]++;
      c.total++;
    }
    return c;
  }

  async function nextDue() {
    let min = null;
    for (const entry of await all()) {
      if ((entry.status === 'queued' || entry.status === 'error') && entry.nextAttempt !== null) {
        if (min === null || entry.nextAttempt < min) min = entry.nextAttempt;
      }
    }
    return min;
  }

  return { add, process, retryNow, remove, clearSent, list, get, counts, nextDue, init };
}
