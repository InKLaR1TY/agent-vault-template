'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

test('install --phone prints the setup steps and warns when sync is off', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'av-phone-'));
  try {
    const engine = path.join(root, 'engine');
    fs.mkdirSync(engine, { recursive: true });
    fs.writeFileSync(path.join(engine, 'config.json'), JSON.stringify({ vault: path.join(root, 'vault') }));
    const env = { ...process.env, USERPROFILE: root, HOME: root, AGENT_VAULT_NO_NETWORK: '1' };
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'install.js'), '--phone', '--engine', engine], { encoding: 'utf8', env });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /personal-access-tokens\/new/);
    assert.match(r.stdout, /Contents, Read and write/);
    assert.match(r.stdout, /github\.io/);
    assert.match(r.stdout, /sync is off/);
    assert.doesNotMatch(r.stdout, /ghp_|github_pat_/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
