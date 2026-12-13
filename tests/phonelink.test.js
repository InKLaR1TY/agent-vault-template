'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const qr = require('../engine/qr');
const { buildLink, run } = require('../engine/phonelink');

const TOKEN = `github_pat_${'A1b2'.repeat(10)}`;

function makeVault(remote) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-link-'));
  const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
  git('init', '-b', 'main');
  if (remote) git('remote', 'add', 'origin', remote);
  return dir;
}

test('qr encoder: square matrix with finder patterns, version grows with length', () => {
  const small = qr.encode('hello');
  const big = qr.encode('x'.repeat(250));
  assert.strictEqual(small.length, 21);
  assert.ok(big.length > small.length);
  for (const m of [small, big]) {
    assert.strictEqual(m.length, m[0].length);
    for (const [r, c] of [[0, 0], [0, m.length - 7], [m.length - 7, 0]]) {
      assert.ok(m[r][c] && m[r][c + 6] && m[r + 6][c] && m[r + 6][c + 6] && !m[r + 1][c + 1] && m[r + 3][c + 3]);
    }
  }
  assert.throws(() => qr.encode('x'.repeat(400)), /too long/);
});

test('link carries repo, optional branch, token and device in the fragment', () => {
  const app = 'https://example.github.io/app/';
  assert.strictEqual(buildLink({ app, repo: 'o/v', branch: 'main' }), `${app}#s=1&r=o/v`);
  assert.strictEqual(buildLink({ app, repo: 'o/v', branch: 'dev', token: TOKEN, device: 'My phone' }), `${app}#s=1&r=o/v&b=dev&t=${TOKEN}&d=My%20phone`);
});

test('without a terminal a token is refused and nothing is printed', async () => {
  const vault = makeVault('https://github.com/o/v.git');
  try {
    const printed = [];
    await assert.rejects(run({ vault, env: { AGENT_VAULT_PHONE_TOKEN: TOKEN }, stdin: {}, stdout: {}, out: (s) => printed.push(s) }), /own terminal/);
    assert.deepStrictEqual(printed, []);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test('a repository-only link is printed with the repo taken from the vault remote', async () => {
  const vault = makeVault('https://github.com/o/v');
  try {
    const printed = [];
    const r = await run({ vault, noToken: true, env: { AGENT_VAULT_PHONE_APP: 'https://example.github.io/app/' }, stdin: {}, stdout: {}, out: (s) => printed.push(s) });
    assert.strictEqual(r.repo, 'o/v');
    assert.strictEqual(r.hasToken, false);
    assert.match(printed.join('\n'), /https:\/\/example\.github\.io\/app\/#s=1&r=o\/v/);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test('a vault without a remote gives a clear error', async () => {
  const vault = makeVault('');
  try {
    await assert.rejects(run({ vault, noToken: true, stdin: {}, stdout: {}, out: () => {} }), /sync/);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test('with a token in a terminal the link stays off screen unless asked', async () => {
  const vault = makeVault('https://github.com/o/v.git');
  try {
    const printed = [];
    const r = await run({ vault, env: { AGENT_VAULT_PHONE_TOKEN: TOKEN }, stdin: { isTTY: true }, stdout: { isTTY: true }, out: (s) => printed.push(s) });
    assert.strictEqual(r.hasToken, true);
    assert.ok(!printed.join('\n').includes(TOKEN));
    printed.length = 0;
    await run({ vault, showLink: true, env: { AGENT_VAULT_PHONE_TOKEN: TOKEN }, stdin: { isTTY: true }, stdout: { isTTY: true }, out: (s) => printed.push(s) });
    assert.ok(printed.join('\n').includes(TOKEN));
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test('rejects text that is not a token', async () => {
  const vault = makeVault('https://github.com/o/v.git');
  try {
    await assert.rejects(run({ vault, env: { AGENT_VAULT_PHONE_TOKEN: 'not a token!' }, stdin: { isTTY: true }, stdout: { isTTY: true }, out: () => {} }), /token/);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});
