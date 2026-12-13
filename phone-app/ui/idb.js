const DB_NAME = 'phone-inbox';
const STORE = 'kv';

function wrap(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

export function openStore(factory = globalThis.indexedDB) {
  if (!factory) return Promise.reject(new Error('IndexedDB is not available'));
  return new Promise((resolve, reject) => {
    let open;
    try {
      open = factory.open(DB_NAME, 1);
    } catch (e) {
      reject(e);
      return;
    }
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
    };
    open.onerror = () => reject(open.error || new Error('IndexedDB open failed'));
    open.onblocked = () => reject(new Error('IndexedDB is blocked'));
    open.onsuccess = () => {
      const db = open.result;
      const run = (mode, fn) => wrap(fn(db.transaction(STORE, mode).objectStore(STORE)));
      resolve({
        put: (key, value) => run('readwrite', (s) => s.put(value, key)).then(() => undefined),
        get: (key) => run('readonly', (s) => s.get(key)),
        delete: (key) => run('readwrite', (s) => s.delete(key)).then(() => undefined),
        list: () => run('readonly', (s) => s.getAllKeys()),
      });
    };
  });
}
