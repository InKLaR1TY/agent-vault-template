'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ENGINE_SRC = path.join(__dirname, '..', 'engine');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'av-engine-'));
  const engine = path.join(root, 'engine');
  const vault = path.join(root, 'vault');
  const home = path.join(root, 'home');
  fs.mkdirSync(engine, { recursive: true });
  fs.mkdirSync(path.join(vault, 'me'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  for (const f of fs.readdirSync(ENGINE_SRC).filter((n) => n.endsWith('.js'))) fs.copyFileSync(path.join(ENGINE_SRC, f), path.join(engine, f));
  fs.writeFileSync(path.join(engine, 'config.json'), JSON.stringify({ vault }));
  fs.writeFileSync(path.join(vault, 'me', 'profile.md'), '# Profile\n- clean\n');
  const env = { ...process.env, USERPROFILE: home, HOME: home, AGENT_VAULT_HOME: engine, AGENT_VAULT_NO_NETWORK: '1' };
  delete env.AGENT_VAULT_DELEGATED;
  const run = (args, input) => spawnSync(process.execPath, [path.join(engine, 'vault.js'), ...args], { encoding: 'utf8', env, input, cwd: root });
  return { root, vault, run };
}

test('stats reports sections and totals without writing', () => {
  const s = setup();
  try {
    const r = s.run(['stats']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /TOTAL/);
    assert.match(r.stdout, /Vault:/);
    assert.ok(!fs.existsSync(path.join(s.root, 'engine', 'state', 'seen.json')));
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('post-tool hook warns about a secret in a vault file without printing it', () => {
  const s = setup();
  try {
    const token = 'ghp_' + 'a1B2c3D4'.repeat(5);
    const file = path.join(s.vault, 'me', 'profile.md');
    fs.writeFileSync(file, `# Profile\nkey = ${token}\n`);
    const payload = JSON.stringify({ cwd: s.root, session_id: 't', tool_name: 'Write', tool_input: { file_path: file } });
    const r = s.run(['hook', 'post-tool', '--agent', 'claude'], payload);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /additionalContext/);
    assert.match(r.stdout, /profile\.md/);
    assert.ok(!r.stdout.includes(token));
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('post-tool hook stays silent for a clean vault file', () => {
  const s = setup();
  try {
    const file = path.join(s.vault, 'me', 'profile.md');
    const payload = JSON.stringify({ cwd: s.root, session_id: 't', tool_name: 'Write', tool_input: { file_path: file } });
    const r = s.run(['hook', 'post-tool', '--agent', 'claude'], payload);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout.trim(), '');
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('later list and tag search work on an empty vault', () => {
  const s = setup();
  try {
    const add = s.run(['later', 'add', '--text', 'try the new thing', '--tags', 'idea']);
    assert.strictEqual(add.status, 0, add.stderr);
    const list = s.run(['later', '--tag', 'idea']);
    assert.match(list.stdout, /try the new thing/);
    const find = s.run(['find', '--tag', 'idea']);
    assert.strictEqual(find.status, 0, find.stderr);
    assert.match(find.stdout, /later\.md/);
    const tags = s.run(['tags']);
    assert.strictEqual(tags.status, 0, tags.stderr);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});
