'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const INSTALL = path.join(ROOT, 'install.js');
const fwd = (p) => p.split(path.sep).join('/');

function makeEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'avt-test-'));
  const env = {
    base,
    home: path.join(base, 'home'),
    vault: path.join(base, 'vault'),
    engine: path.join(base, 'engine'),
    project: path.join(base, 'project'),
  };
  fs.mkdirSync(env.home, { recursive: true });
  env.claudeSettings = path.join(env.home, '.claude', 'settings.json');
  env.codexHooks = path.join(env.home, '.codex', 'hooks.json');
  env.claudeMd = path.join(env.home, '.claude', 'CLAUDE.md');
  env.agentsMd = path.join(env.home, '.codex', 'AGENTS.md');
  env.config = path.join(env.engine, 'config.json');
  return env;
}

function childEnv(env) {
  return { ...process.env, USERPROFILE: env.home, HOME: env.home, AGENT_VAULT_NO_NETWORK: '1' };
}

function install(env, extra = []) {
  return spawnSync(process.execPath, [INSTALL, '--vault', env.vault, '--engine', env.engine, ...extra], {
    encoding: 'utf8',
    env: childEnv(env),
    cwd: env.base,
    timeout: 120000,
  });
}

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function snapshot(env) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.name === '.git') continue;
      if (e.isDirectory()) walk(p);
      else out[path.relative(env.base, p)] = fs.readFileSync(p).toString('base64');
    }
  };
  walk(env.base);
  return out;
}

function cleanup(env) {
  fs.rmSync(env.base, { recursive: true, force: true });
}

function hookCommands(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  for (const groups of Object.values(doc.hooks)) for (const g of groups) for (const h of g.hooks) out.push(h.command);
  return out;
}

test('fresh install creates everything and verifies', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Verification passed/);

  assert.ok(fs.existsSync(path.join(env.vault, 'me', 'profile.md')));
  assert.ok(fs.existsSync(path.join(env.vault, 'README.md')));
  assert.ok(fs.existsSync(path.join(env.vault, 'projects')));
  assert.ok(fs.existsSync(path.join(env.vault, '.git')));

  assert.ok(fs.existsSync(path.join(env.engine, 'vault.js')));
  assert.ok(fs.existsSync(path.join(env.engine, 'extras.js')));
  assert.ok(fs.existsSync(path.join(env.engine, 'VERSION')));
  const cfg = JSON.parse(fs.readFileSync(env.config, 'utf8'));
  assert.strictEqual(path.resolve(cfg.vault), path.resolve(env.vault));

  const engineCmd = fwd(path.join(env.engine, 'vault.js'));
  for (const file of [env.claudeSettings, env.codexHooks]) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const event of ['SessionStart', 'PostToolUse', 'Stop']) {
      assert.ok(Array.isArray(doc.hooks[event]) && doc.hooks[event].length === 1, `${file} ${event}`);
    }
    const cmds = hookCommands(file);
    assert.ok(cmds.every((c) => c.includes(engineCmd)));
    assert.ok(cmds.some((c) => c.includes('hook session-start')));
  }

  for (const file of [env.claudeMd, env.agentsMd]) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes('<!-- agent-vault:start -->') && text.includes('<!-- agent-vault:end -->'));
    assert.ok(text.includes(env.vault));
    assert.ok(!text.includes('{{'));
  }
});

test('second run changes nothing', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  assert.strictEqual(install(env).status, 0);
  const files = [env.claudeSettings, env.codexHooks, env.claudeMd, env.agentsMd, env.config];
  const before = files.map((f) => fs.readFileSync(f));
  const filesBefore = Object.keys(snapshot(env)).filter((k) => !k.includes(`${path.sep}state${path.sep}`)).sort();
  const r = install(env);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  files.forEach((f, i) => assert.ok(before[i].equals(fs.readFileSync(f)), `${f} changed`));
  const filesAfter = Object.keys(snapshot(env)).filter((k) => !k.includes(`${path.sep}state${path.sep}`)).sort();
  assert.deepStrictEqual(filesAfter, filesBefore);
});

test('update on a live machine keeps hand-written data byte-identical', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const engineCmd = fwd(path.join(env.engine, 'vault.js'));

  const claudeMd = '# Shared vault (hand written)\r\n\r\nMy own rules.\r\n';
  const agentsMd = '# Shared vault\n\nHand-written codex rules\n';
  put(env.claudeMd, claudeMd);
  put(env.agentsMd, agentsMd);

  const claudeSettings = '{\n    "theme": "dark",\n    "hooks": {\n        "SessionStart": [\n            {"hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook session-start --agent claude", "timeout": 20}]}\n        ],\n        "PostToolUse": [\n            {"matcher": "Edit", "hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook post-tool --agent claude", "timeout": 10}]}\n        ],\n        "Stop": [\n            {"hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook stop --agent claude", "timeout": 20}]}\n        ]\n    }\n}\n';
  const codexHooks = '{\n\t"hooks": {\n\t\t"SessionStart": [{"hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook session-start --agent codex", "timeout": 20}]}],\n\t\t"PostToolUse": [{"hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook post-tool --agent codex", "timeout": 10}]}],\n\t\t"Stop": [{"hooks": [{"type": "command", "command": "node \\"' + engineCmd + '\\" hook stop --agent codex", "timeout": 20}]}]\n\t}\n}\n';
  put(env.claudeSettings, claudeSettings);
  put(env.codexHooks, codexHooks);

  const cfg = JSON.stringify({ vault: env.vault, maxParallel: 7 }, null, 2) + '\n';
  put(env.config, cfg);

  const profile = 'My real profile\n';
  const card = '# my project card\n';
  put(path.join(env.vault, 'me', 'profile.md'), profile);
  put(path.join(env.vault, 'projects', 'demo', 'card.md'), card);

  const r = install(env);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Verification passed/);

  assert.strictEqual(fs.readFileSync(env.claudeMd, 'utf8'), claudeMd);
  assert.strictEqual(fs.readFileSync(env.agentsMd, 'utf8'), agentsMd);
  assert.strictEqual(fs.readFileSync(env.claudeSettings, 'utf8'), claudeSettings);
  assert.strictEqual(fs.readFileSync(env.codexHooks, 'utf8'), codexHooks);
  assert.strictEqual(fs.readFileSync(env.config, 'utf8'), cfg);
  assert.strictEqual(JSON.parse(fs.readFileSync(env.config, 'utf8')).maxParallel, 7);

  assert.strictEqual(fs.readFileSync(path.join(env.vault, 'me', 'profile.md'), 'utf8'), profile);
  assert.strictEqual(fs.readFileSync(path.join(env.vault, 'projects', 'demo', 'card.md'), 'utf8'), card);
  assert.ok(!fs.existsSync(path.join(env.vault, 'README.md')));
  assert.ok(!fs.existsSync(path.join(env.vault, 'playbooks')));
  assert.ok(!fs.existsSync(path.join(env.vault, 'shared')));

  const stray = fs.readdirSync(path.join(env.home, '.claude')).filter((n) => n.includes('.bak-'));
  assert.deepStrictEqual(stray, []);
});

test('hooks of other tools are preserved', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const other = { type: 'command', command: 'echo other-tool', timeout: 5 };
  put(env.claudeSettings, JSON.stringify({
    model: 'x',
    hooks: {
      SessionStart: [{ hooks: [other] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [other] }],
    },
  }, null, 2));
  put(env.codexHooks, JSON.stringify({ hooks: { Stop: [{ hooks: [other] }] } }, null, 2));

  const r = install(env);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);

  const claude = JSON.parse(fs.readFileSync(env.claudeSettings, 'utf8'));
  assert.strictEqual(claude.model, 'x');
  assert.deepStrictEqual(claude.hooks.PreToolUse, [{ matcher: 'Bash', hooks: [other] }]);
  assert.ok(claude.hooks.SessionStart.some((g) => g.hooks.some((h) => h.command === 'echo other-tool')));
  assert.ok(claude.hooks.SessionStart.some((g) => g.hooks.some((h) => h.command.includes('hook session-start'))));
  assert.ok(claude.hooks.Stop.some((g) => g.hooks.some((h) => h.command.includes('hook stop'))));

  const codex = JSON.parse(fs.readFileSync(env.codexHooks, 'utf8'));
  assert.ok(codex.hooks.Stop.some((g) => g.hooks.some((h) => h.command === 'echo other-tool')));
  assert.ok(codex.hooks.Stop.some((g) => g.hooks.some((h) => h.command.includes('hook stop'))));
  assert.ok(codex.hooks.SessionStart.length === 1);
});

test('invalid JSON in settings.json aborts and leaves the file unchanged', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const broken = '{ "hooks": { oops ';
  put(env.claudeSettings, broken);
  const r = install(env);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /not valid JSON/);
  assert.strictEqual(fs.readFileSync(env.claudeSettings, 'utf8'), broken);
  assert.ok(!fs.existsSync(env.codexHooks));
  assert.deepStrictEqual(fs.readdirSync(path.dirname(env.claudeSettings)), ['settings.json']);
});

test('--dry-run writes nothing', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const before = snapshot(env);
  const r = install(env, ['--dry-run']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[dry-run\]/);
  assert.deepStrictEqual(snapshot(env), before);
  assert.ok(!fs.existsSync(env.vault));
  assert.ok(!fs.existsSync(env.engine));
  assert.ok(!fs.existsSync(path.join(env.home, '.claude')));
  assert.ok(!fs.existsSync(path.join(env.home, '.codex')));
});

test('installed engine runs: context and session-start hook', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  assert.strictEqual(install(env).status, 0);
  const vaultJs = path.join(env.engine, 'vault.js');
  const run = (args, input) => spawnSync(process.execPath, [vaultJs, ...args], {
    encoding: 'utf8',
    env: { ...childEnv(env), AGENT_VAULT_HOME: env.engine },
    cwd: env.base,
    input,
    timeout: 60000,
  });

  const ctx = run(['context', env.vault]);
  assert.strictEqual(ctx.status, 0, ctx.stderr);
  assert.match(ctx.stdout, /# Shared vault/);

  fs.mkdirSync(env.project, { recursive: true });
  const g = spawnSync('git', ['init', '-q'], { cwd: env.project, encoding: 'utf8' });
  assert.strictEqual(g.status, 0);
  const payload = JSON.stringify({ cwd: env.project, session_id: 'test-session', hook_event_name: 'SessionStart' });
  const hook = run(['hook', 'session-start', '--agent', 'claude'], payload);
  assert.strictEqual(hook.status, 0, hook.stderr);
  assert.match(hook.stdout, /# Shared vault: /);
});
