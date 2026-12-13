import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, sampleItem } from './helpers.js';
import { createQueue, memoryStore, backoffMs, MAX_BYTES, WARN_BYTES } from '../lib/queue.js';

function clock(start = 1_000_000) {
  const c = { t: start, now: () => c.t, advance: (ms) => (c.t += ms) };
  return c;
}

test('happy path: queued -> sent, kept for history until clearSent', async () => {
  const t = await setup();
  try {
    const changes = [];
    const q = createQueue({ store: memoryStore(), client: t.client, onChange: (c) => changes.push(c) });
    const item = sampleItem(1);
    const added = await q.add(item);
    assert.equal(added.status, 'queued');
    assert.deepEqual(await q.counts(), { queued: 1, sending: 0, sent: 0, error: 0, total: 1 });
    const r = await q.process();
    assert.deepEqual(r, { sent: 1, failed: 0 });
    const [entry] = await q.list();
    assert.equal(entry.status, 'sent');
    assert.ok(entry.commit);
    assert.equal(entry.fileNames[0], 'item.md');
    assert.equal(entry.preview, 'hello 1');
    assert.equal(entry.files, undefined);
    assert.ok(t.mock.inspect().paths.includes(`${item.folder}item.md`));
    assert.ok(changes.length >= 3);
    await q.clearSent();
    assert.deepEqual(await q.list(), []);
  } finally {
    await t.close();
  }
});

test('items are sent one by one in order', async () => {
  const t = await setup();
  try {
    const c = clock();
    const q = createQueue({ store: memoryStore(), client: t.client, now: c.now });
    for (const n of [1, 2, 3]) {
      await q.add(sampleItem(n));
      c.advance(10);
    }
    assert.deepEqual(await q.process(), { sent: 3, failed: 0 });
    assert.deepEqual(t.mock.inspect().log.map((x) => x.message).slice(0, 3), ['inbox: 20261213-091503-abcd', 'inbox: 20261213-091502-abcd', 'inbox: 20261213-091501-abcd']);
  } finally {
    await t.close();
  }
});

test('server error: status error, attempts, exponential backoff, retried after nextAttempt', async () => {
  const t = await setup();
  try {
    const c = clock();
    const q = createQueue({ store: memoryStore(), client: t.client, now: c.now });
    await q.add(sampleItem(1));
    t.mock.fail({ status: 500, times: 3 });
    await q.process();
    let [e] = await q.list();
    assert.equal(e.status, 'error');
    assert.equal(e.error.kind, 'server');
    assert.equal(e.attempts, 1);
    assert.equal(e.nextAttempt, c.t + 2000);
    assert.deepEqual(await q.process(), { sent: 0, failed: 0 });
    assert.equal((await q.list())[0].attempts, 1);
    c.advance(2000);
    await q.process();
    [e] = await q.list();
    assert.equal(e.attempts, 2);
    assert.equal(e.nextAttempt, c.t + 4000);
    assert.equal(await q.nextDue(), e.nextAttempt);
    c.advance(4000);
    await q.process();
    c.advance(8000);
    assert.deepEqual(await q.process(), { sent: 1, failed: 0 });
    assert.equal((await q.list())[0].status, 'sent');
  } finally {
    await t.close();
  }
});

test('backoff doubles from 2s and caps at 10 minutes', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(backoffMs), [2000, 4000, 8000, 16000, 32000]);
  assert.equal(backoffMs(20), 600000);
});

test('network failure stops the run and keeps the rest queued', async () => {
  const t = await setup();
  try {
    const q = createQueue({ store: memoryStore(), client: t.client });
    await q.add(sampleItem(1));
    await q.add(sampleItem(2));
    t.mock.fail({ drop: true, times: 1 });
    const r = await q.process();
    assert.deepEqual(r, { sent: 0, failed: 1 });
    const list = await q.list();
    assert.equal(list[0].error.kind, 'network');
    assert.equal(list[1].status, 'queued');
  } finally {
    await t.close();
  }
});

test('auth error stops retrying until retryNow', async () => {
  const t = await setup();
  try {
    const c = clock();
    const q = createQueue({ store: memoryStore(), client: t.client, now: c.now });
    await q.add(sampleItem(1));
    t.mock.fail({ status: 401, times: 1 });
    await q.process();
    let [e] = await q.list();
    assert.equal(e.error.kind, 'auth');
    assert.equal(e.nextAttempt, null);
    assert.equal(await q.nextDue(), null);
    c.advance(24 * 3600 * 1000);
    assert.deepEqual(await q.process(), { sent: 0, failed: 0 });
    [e] = await q.list();
    assert.equal(e.status, 'error');
    const after = await q.retryNow(e.id);
    assert.equal(after.status, 'sent');
  } finally {
    await t.close();
  }
});

test('retryNow overrides the backoff wait', async () => {
  const t = await setup();
  try {
    const q = createQueue({ store: memoryStore(), client: t.client, now: clock().now });
    const { id } = await q.add(sampleItem(1));
    t.mock.fail({ status: 500, times: 1 });
    await q.process();
    assert.equal((await q.list())[0].status, 'error');
    assert.equal((await q.retryNow(id)).status, 'sent');
    assert.equal(await q.retryNow('missing'), null);
  } finally {
    await t.close();
  }
});

test('rate limit beyond the allowed wait is scheduled via nextAttempt', async () => {
  const t = await setup();
  try {
    const c = clock();
    const q = createQueue({ store: memoryStore(), client: t.client, now: c.now });
    await q.add(sampleItem(1));
    t.mock.fail({ status: 429, times: 1, headers: { 'retry-after': '3600' } });
    await q.process();
    const [e] = await q.list();
    assert.equal(e.error.kind, 'ratelimit');
    assert.equal(e.nextAttempt, c.t + 3600000);
  } finally {
    await t.close();
  }
});

test('crash while sending recovers to queued on the next start', async () => {
  const t = await setup();
  try {
    const store = memoryStore();
    const item = sampleItem(1);
    await store.put(`item:${item.id}`, { id: item.id, folder: item.folder, files: item.files, fileNames: ['item.md'], status: 'sending', attempts: 0, error: null, nextAttempt: null, createdAt: 1, size: 1, warning: null });
    const q = createQueue({ store, client: t.client });
    assert.equal((await q.list())[0].status, 'queued');
    assert.deepEqual(await q.process(), { sent: 1, failed: 0 });
  } finally {
    await t.close();
  }
});

test('queue survives restart with the same store', async () => {
  const t = await setup();
  try {
    const store = memoryStore();
    const q1 = createQueue({ store, client: t.client });
    await q1.add(sampleItem(1));
    const q2 = createQueue({ store, client: t.client });
    assert.equal((await q2.counts()).queued, 1);
    await q2.process();
    assert.equal((await createQueue({ store, client: t.client }).counts()).sent, 1);
  } finally {
    await t.close();
  }
});

test('size limits: refuse over 25 MB, warn over 20 MB', async () => {
  const t = await setup();
  try {
    const q = createQueue({ store: memoryStore(), client: t.client });
    const mk = (bytes, n) => {
      const it = sampleItem(n);
      it.files.push({ path: `${it.folder}video.mp4`, content: new Uint8Array(bytes) });
      return it;
    };
    await assert.rejects(q.add(mk(MAX_BYTES + 1, 1)), (e) => e.kind === 'toolarge');
    assert.equal((await q.counts()).total, 0);
    const warn = await q.add(mk(WARN_BYTES + 1, 2));
    assert.equal(warn.warning, 'large');
    const fine = await q.add(mk(10, 3));
    assert.equal(fine.warning, null);
  } finally {
    await t.close();
  }
});

test('remove deletes an item; concurrent process calls share one run', async () => {
  const t = await setup();
  try {
    const q = createQueue({ store: memoryStore(), client: t.client });
    const a = await q.add(sampleItem(1));
    await q.add(sampleItem(2));
    await q.remove(a.id);
    const [r1, r2] = await Promise.all([q.process(), q.process()]);
    assert.deepEqual(r1, r2);
    assert.equal(r1.sent, 1);
    assert.equal(t.mock.inspect().log.length, 2);
  } finally {
    await t.close();
  }
});
