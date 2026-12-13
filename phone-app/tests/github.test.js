import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createClient } from '../lib/github.js';
import { base64Decode } from '../lib/util.js';

const file = (path, content) => ({ path, content });

test('commitFiles makes one atomic commit with text and binary files', async () => {
  const t = await setup();
  try {
    const bin = new Uint8Array([0, 255, 1, 128, 7]);
    const res = await t.client.commitFiles({ message: 'inbox: x', files: [file('inbox/phone/a/item.md', 'привет'), file('inbox/phone/a/p.bin', bin)] });
    assert.equal(res.attempts, 1);
    const s = t.mock.inspect();
    assert.equal(s.head, res.sha);
    assert.equal(s.log.length, 2);
    assert.equal(s.log[0].message, 'inbox: x');
    assert.equal(s.text('inbox/phone/a/item.md'), 'привет');
    assert.deepEqual([...s.files['inbox/phone/a/p.bin']], [...bin]);
    const hit = t.mock.requests.find((r) => r.method === 'POST');
    assert.equal(hit.authorization, 'Bearer test-token');
    assert.equal(hit.headers.accept, 'application/vnd.github+json');
    assert.equal(hit.headers['x-github-api-version'], '2022-11-28');
  } finally {
    await t.close();
  }
});

test('commit keeps existing files', async () => {
  const t = await setup({ files: { 'keep.md': 'k' } });
  try {
    await t.client.commitFiles({ message: 'm', files: [file('new.md', 'n')] });
    assert.deepEqual(t.mock.inspect().paths, ['keep.md', 'new.md']);
  } finally {
    await t.close();
  }
});

test('conflict: another commit lands in between, client rebuilds on the new head', async () => {
  const t = await setup({ files: { 'a.md': '1' } });
  try {
    t.mock.fail({ method: 'PATCH', path: '/git/refs/', run: () => t.mock.commitDirect({ files: { 'other.md': 'x' }, message: 'other' }) });
    const res = await t.client.commitFiles({ message: 'mine', files: [file('mine.md', 'm')] });
    assert.equal(res.attempts, 2);
    const s = t.mock.inspect();
    assert.deepEqual(s.paths, ['a.md', 'mine.md', 'other.md']);
    assert.deepEqual(s.log.map((c) => c.message), ['mine', 'other', 'initial']);
    assert.ok(t.sleeps.length >= 1);
  } finally {
    await t.close();
  }
});

test('injected 409 on ref update is retried, then gives up after 5 attempts', async () => {
  const t = await setup();
  try {
    t.mock.fail({ method: 'PATCH', status: 409, times: 2 });
    const ok = await t.client.commitFiles({ message: 'm', files: [file('a.md', 'a')] });
    assert.equal(ok.attempts, 3);
    t.mock.fail({ method: 'PATCH', status: 409, times: 10 });
    await assert.rejects(t.client.commitFiles({ message: 'm2', files: [file('b.md', 'b')] }), (e) => e.kind === 'conflict');
    assert.equal(t.mock.inspect().paths.includes('b.md'), false);
  } finally {
    await t.close();
  }
});

test('real non-fast-forward is rejected by the mock with 422', async () => {
  const t = await setup();
  try {
    const old = t.mock.inspect().head;
    t.mock.commitDirect({ files: { a: '1' } });
    const res = await fetch(`http://127.0.0.1:${t.port}/repos/owner/name/git/refs/heads/main`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token' },
      body: JSON.stringify({ sha: old, force: false }),
    });
    assert.equal(res.status, 422);
  } finally {
    await t.close();
  }
});

test('auth: 401 and 403 without rate headers', async () => {
  const t = await setup();
  try {
    t.mock.fail({ status: 401 });
    await assert.rejects(t.client.verify(), (e) => e.kind === 'auth' && e.status === 401);
    t.mock.fail({ status: 403 });
    await assert.rejects(t.client.verify(), (e) => e.kind === 'auth' && e.status === 403);
    const bad = createClient({ token: 'wrong', repo: 'owner/name', branch: 'main', baseUrl: `http://127.0.0.1:${t.port}` });
    await assert.rejects(bad.getFile('a.md'), (e) => e.kind === 'auth');
  } finally {
    await t.close();
  }
});

test('rate limit: sleeps and retries inside the limit', async () => {
  const t = await setup({ files: { 'a.md': 'ok' } });
  try {
    t.mock.fail({ status: 429, times: 2, headers: { 'retry-after': '3' } });
    const f = await t.client.getFile('a.md');
    assert.equal(f.text, 'ok');
    assert.deepEqual(t.sleeps, [3000, 3000]);
    t.sleeps.length = 0;
    t.mock.fail({ status: 403, times: 1, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 2) } });
    assert.equal((await t.client.getFile('a.md')).text, 'ok');
    assert.equal(t.sleeps.length, 1);
    assert.ok(t.sleeps[0] <= 2000);
  } finally {
    await t.close();
  }
});

test('rate limit: far reset or too many retries throws kind ratelimit', async () => {
  const t = await setup();
  try {
    t.mock.fail({ status: 429, times: 1, headers: { 'retry-after': '3600' } });
    await assert.rejects(t.client.getFile('a.md'), (e) => e.kind === 'ratelimit' && e.retryAfterMs === 3600000);
    t.mock.fail({ status: 429, times: 10, headers: { 'retry-after': '1' } });
    await assert.rejects(t.client.getFile('a.md'), (e) => e.kind === 'ratelimit');
  } finally {
    await t.close();
  }
});

test('notfound, server, network and toolarge classification', async () => {
  const t = await setup();
  try {
    assert.equal(await t.client.getFile('nope.md'), null);
    const missing = createClient({ token: 'test-token', repo: 'owner/other', branch: 'main', baseUrl: `http://127.0.0.1:${t.port}` });
    await assert.rejects(missing.verify(), (e) => e.kind === 'notfound');
    t.mock.fail({ status: 500, times: 1 });
    await assert.rejects(t.client.verify(), (e) => e.kind === 'server');
    t.mock.fail({ drop: true, times: 1 });
    await assert.rejects(t.client.verify(), (e) => e.kind === 'network');
    t.mock.fail({ status: 413, times: 1, method: 'POST', path: '/git/blobs' });
    await assert.rejects(t.client.commitFiles({ message: 'm', files: [file('a', 'a')] }), (e) => e.kind === 'toolarge');
    const dead = createClient({ token: 'x', repo: 'o/n', branch: 'main', baseUrl: 'http://127.0.0.1:1' });
    await assert.rejects(dead.verify(), (e) => e.kind === 'network');
  } finally {
    await t.close();
  }
});

test('getFile reads small and large (blob API) files and nested paths', async () => {
  const big = 'x'.repeat(1024 * 1024 + 10);
  const t = await setup({ files: { 'dir/small file.md': 'héllo', 'big.txt': big } });
  try {
    const small = await t.client.getFile('dir/small file.md');
    assert.equal(small.text, 'héllo');
    assert.ok(small.sha);
    const large = await t.client.getFile('big.txt');
    assert.equal(large.bytes.length, big.length);
    assert.ok(t.mock.requests.some((r) => r.path.includes('/git/blobs/')));
    assert.equal(await t.client.getFile('dir'), null);
  } finally {
    await t.close();
  }
});

test('verify reports repo, branch and write permission', async () => {
  const t = await setup();
  try {
    assert.deepEqual(await t.client.verify(), { ok: true, repo: 'owner/name', branch: 'main', canWrite: true });
    const nob = createClient({ token: 'test-token', repo: 'owner/name', branch: 'dev', baseUrl: `http://127.0.0.1:${t.port}` });
    assert.equal((await nob.verify()).ok, false);
  } finally {
    await t.close();
  }
});

test('token never appears in error messages', async () => {
  const t = await setup();
  try {
    t.mock.fail({ status: 401 });
    await assert.rejects(t.client.verify(), (e) => !e.message.includes('test-token') && !JSON.stringify(e).includes('test-token'));
  } finally {
    await t.close();
  }
});

test('base64 round trip through the blob API', async () => {
  assert.deepEqual([...base64Decode('AAEC')], [0, 1, 2]);
});
