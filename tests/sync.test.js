'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function machine(root, name) {
  const dir = path.join(root, name);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const m = { dir, home, vault: path.join(dir, 'vault'), engine: path.join(dir, 'engine') };
  m.env = { ...process.env, AGENT_VAULT_GH: 'none', AGENT_VAULT_TESTING: '1', USERPROFILE: home, HOME: home, AGENT_VAULT_HOME: m.engine, AGENT_VAULT_NO_NETWORK: '1', GIT_TERMINAL_PROMPT: '0' };
  delete m.env.AGENT_VAULT_DELEGATED;
  m.install = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'install.js'), '--vault', m.vault, '--engine', m.engine, ...args], { encoding: 'utf8', env: m.env });
  m.vj = (args, input) => spawnSync(process.execPath, [path.join(m.engine, 'vault.js'), ...args], { encoding: 'utf8', env: m.env, input, cwd: dir });
  m.git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: m.env });
  return m;
}

function project(m, name) {
  const dir = path.join(m.dir, 'work', name);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  return dir;
}

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'av-sync-'));
  const bare = path.join(root, 'remote.git');
  spawnSync('git', ['init', '--bare', '-q', bare]);
  return { root, bare, a: machine(root, 'a'), b: machine(root, 'b') };
}

test('first computer pushes the whole vault with minimal ignore rules and machine-local paths', () => {
  const w = world();
  try {
    const r = w.a.install('--sync-url', w.bare, '--no-hooks', '--no-instructions');
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const ignore = fs.readFileSync(path.join(w.a.vault, '.gitignore'), 'utf8');
    assert.match(ignore, /workspace/);
    assert.match(ignore, /paths\.local\.json/);
    assert.doesNotMatch(ignore, /assets/);
    assert.match(fs.readFileSync(path.join(w.a.vault, '.gitattributes'), 'utf8'), /\*\.md merge=union/);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(w.a.engine, 'config.json'), 'utf8')).sync.enabled, true);
    const log = spawnSync('git', ['-C', w.bare, 'log', '--oneline'], { encoding: 'utf8' });
    assert.ok(log.stdout.trim().length > 0);
    const p = project(w.a, 'shared-proj');
    assert.strictEqual(w.a.vj(['register', p, '--exact']).status, 0);
    assert.strictEqual(w.a.vj(['sync', 'now']).status, 0);
    const shared = JSON.parse(fs.readFileSync(path.join(w.a.vault, '_system', 'projects.json'), 'utf8'));
    assert.ok(shared['shared-proj']);
    assert.strictEqual(shared['shared-proj'].path, undefined);
    const local = JSON.parse(fs.readFileSync(path.join(w.a.vault, '_system', 'paths.local.json'), 'utf8'));
    assert.ok(local['shared-proj'].path);
    const tracked = spawnSync('git', ['-C', w.bare, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' }).stdout;
    assert.doesNotMatch(tracked, /paths\.local\.json/);
  } finally {
    fs.rmSync(w.root, { recursive: true, force: true });
  }
});

test('second computer joins, reuses the project slug and merges parallel edits', () => {
  const w = world();
  try {
    assert.strictEqual(w.a.install('--sync-url', w.bare, '--no-hooks', '--no-instructions').status, 0);
    assert.strictEqual(w.a.vj(['register', project(w.a, 'shared-proj'), '--exact']).status, 0);
    fs.writeFileSync(path.join(w.a.vault, 'projects', 'shared-proj', 'card.md'), '# shared-proj\nPath: x\nUpdated: 2026-01-01\n\n## Goal\nFrom computer A\n');
    assert.strictEqual(w.a.vj(['sync', 'now']).status, 0);

    const j = w.b.install('--sync-join', w.bare, '--no-hooks', '--no-instructions');
    assert.strictEqual(j.status, 0, j.stdout + j.stderr);
    assert.match(fs.readFileSync(path.join(w.b.vault, 'projects', 'shared-proj', 'card.md'), 'utf8'), /From computer A/);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(w.b.engine, 'config.json'), 'utf8')).sync.enabled, true);

    const reg = w.b.vj(['register', project(w.b, 'shared-proj'), '--exact']);
    assert.strictEqual(reg.status, 0, reg.stderr);
    assert.match(reg.stdout, /^shared-proj ->/);
    assert.ok(!fs.existsSync(path.join(w.b.vault, 'projects', 'shared-proj-2')));
    const local = JSON.parse(fs.readFileSync(path.join(w.b.vault, '_system', 'paths.local.json'), 'utf8'));
    assert.ok(local['shared-proj'].path.includes(path.join('b', 'work')));

    const pa = path.join(w.a.vault, 'me', 'profile.md');
    const pb = path.join(w.b.vault, 'me', 'profile.md');
    fs.appendFileSync(pa, '- line from A\n');
    fs.appendFileSync(pb, '- line from B\n');
    assert.strictEqual(w.a.vj(['sync', 'now']).status, 0);
    const nb = w.b.vj(['sync', 'now']);
    assert.strictEqual(nb.status, 0, nb.stderr);
    const merged = fs.readFileSync(pb, 'utf8');
    assert.match(merged, /line from A/);
    assert.match(merged, /line from B/);
    assert.strictEqual(w.a.vj(['sync', 'pull']).status, 0);
    const onA = fs.readFileSync(pa, 'utf8');
    assert.match(onA, /line from A/);
    assert.match(onA, /line from B/);
  } finally {
    fs.rmSync(w.root, { recursive: true, force: true });
  }
});

test('session start survives an unreachable remote and tells the agent', () => {
  const w = world();
  try {
    assert.strictEqual(w.a.install('--sync-url', w.bare, '--no-hooks', '--no-instructions').status, 0);
    fs.rmSync(w.bare, { recursive: true, force: true });
    const payload = JSON.stringify({ cwd: w.a.dir, session_id: 's1' });
    const r = w.a.vj(['hook', 'session-start', '--agent', 'claude'], payload);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /## Vault sync/);
    assert.match(r.stdout, /offline|reach/);
    assert.match(r.stdout, /# Shared vault/);
  } finally {
    fs.rmSync(w.root, { recursive: true, force: true });
  }
});

test('sync off leaves the session context untouched', () => {
  const w = world();
  try {
    assert.strictEqual(w.a.install('--no-hooks', '--no-instructions').status, 0);
    const r = w.a.vj(['hook', 'session-start', '--agent', 'claude'], JSON.stringify({ cwd: w.a.dir, session_id: 's2' }));
    assert.strictEqual(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /Vault sync/);
    assert.match(w.a.vj(['sync', 'status']).stdout, /Sync: off/);
  } finally {
    fs.rmSync(w.root, { recursive: true, force: true });
  }
});

test('installer refuses to install gh or log in without consent', () => {
  const w = world();
  try {
    const env = { ...w.a.env, AGENT_VAULT_GH: 'none' };
    const r = spawnSync(process.execPath, [path.join(ROOT, 'install.js'), '--vault', w.a.vault, '--engine', w.a.engine, '--sync', '--no-hooks', '--no-instructions'], { encoding: 'utf8', env, input: '' });
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /gh|GitHub CLI/);
    assert.ok(!fs.existsSync(path.join(w.a.engine, 'vault.js')) || !fs.existsSync(path.join(w.a.vault, '.git')));
  } finally {
    fs.rmSync(w.root, { recursive: true, force: true });
  }
});
