#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const HOME = os.homedir();
const START = '<!-- agent-vault:start -->';
const END = '<!-- agent-vault:end -->';
const ENGINE_FILES = ['vault.js', 'extras.js'];
const USAGE = `Usage: node install.js --vault <dir> [--engine <dir>] [--agents claude,codex] [--dry-run] [--no-hooks] [--no-instructions] [--force-instructions]
       node install.js --status [--engine <dir>]
Defaults: engine ${path.join(HOME, '.agent-vault')}, agents claude,codex. Existing vault data is never overwritten.`;

function parse(argv) {
  const o = { agents: 'claude,codex' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const k = a.slice(2);
    if (['dry-run', 'no-hooks', 'no-instructions', 'force-instructions', 'status', 'help'].includes(k)) o[k] = true;
    else if (['vault', 'engine', 'agents'].includes(k)) {
      if (i + 1 >= argv.length) throw new Error(`--${k} needs a value`);
      o[k] = argv[++i];
    } else throw new Error(`Unknown option: ${a}`);
  }
  return o;
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch { return null; } };
const same = (a, b) => path.resolve(a).replace(/[\\/]+$/, '').toLowerCase() === path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();
const fwd = (p) => p.split(path.sep).join('/');
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

function main() {
  const o = parse(process.argv.slice(2));
  if (o.help) { console.log(USAGE); return; }
  const engine = path.resolve(o.engine || path.join(HOME, '.agent-vault'));
  const version = (readText(path.join(ROOT, 'VERSION')) || 'unknown').trim();

  if (o.status) {
    const have = (readText(path.join(engine, 'VERSION')) || 'not installed').trim();
    const cfg = readText(path.join(engine, 'config.json'));
    console.log(`Package version: ${version}\nInstalled engine: ${have} (${engine})\nVault: ${cfg ? JSON.parse(cfg).vault : 'unknown'}`);
    return;
  }

  if (!o.vault) throw new Error(`--vault is required.\n${USAGE}`);
  const vault = path.resolve(o.vault);
  const dry = !!o['dry-run'];
  const agents = o.agents.split(',').map((s) => s.trim()).filter(Boolean);
  for (const a of agents) if (!['claude', 'codex'].includes(a)) throw new Error(`Unknown agent: ${a}`);
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) throw new Error(`Node 18 or newer is required, found ${process.versions.node}.`);
  const gitCheck = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (gitCheck.status !== 0) throw new Error('git is not available in PATH.');

  const say = (m) => console.log(`${dry ? '[dry-run] ' : ''}${m}`);
  const put = (f, s) => { if (!dry) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, 'utf8'); } };
  const backup = (f) => { if (fs.existsSync(f) && !dry) fs.copyFileSync(f, `${f}.bak-agent-vault-${stamp()}`); };

  installVault(vault, say, dry);
  installEngine(engine, vault, version, say, put, backup, dry);
  const cmdBase = `node "${fwd(path.join(engine, 'vault.js'))}"`;
  if (!o['no-hooks']) {
    if (agents.includes('claude')) claudeHooks(cmdBase, engine, say, put, backup);
    if (agents.includes('codex')) codexHooks(cmdBase, engine, say, put, backup);
  }
  if (!o['no-instructions']) {
    if (agents.includes('claude')) instructions(path.join(HOME, '.claude', 'CLAUDE.md'), 'CLAUDE.md.template', vault, engine, o['force-instructions'], say, put, backup);
    if (agents.includes('codex')) instructions(path.join(HOME, '.codex', 'AGENTS.md'), 'AGENTS.md.template', vault, engine, o['force-instructions'], say, put, backup);
  }
  if (!dry) verify(engine, vault);
  say(`Done. Restart Claude Code and Codex so they pick up the hooks. Codex asks you to trust the new hooks once.`);
}

function installVault(vault, say, dry) {
  const src = path.join(ROOT, 'vault-template');
  let created = 0;
  const walk = (s, d) => {
    for (const e of fs.readdirSync(s, { withFileTypes: true })) {
      const sp = path.join(s, e.name);
      const dp = path.join(d, e.name);
      if (e.isDirectory()) { if (!dry) fs.mkdirSync(dp, { recursive: true }); walk(sp, dp); }
      else if (!fs.existsSync(dp)) { if (!dry) { fs.mkdirSync(path.dirname(dp), { recursive: true }); fs.copyFileSync(sp, dp); } created++; }
    }
  };
  const existing = fs.existsSync(path.join(vault, 'me', 'profile.md')) || fs.existsSync(path.join(vault, 'projects', 'README.md')) ||
    (fs.existsSync(path.join(vault, 'projects')) && fs.readdirSync(path.join(vault, 'projects')).some((n) => n !== '.gitkeep'));
  if (!dry) fs.mkdirSync(vault, { recursive: true });
  if (existing) say(`Vault ${vault}: existing vault detected, template files not copied.`);
  else {
    walk(src, vault);
    say(`Vault ${vault}: ${created} new file(s) from the template, existing files untouched.`);
  }
  if (!fs.existsSync(path.join(vault, '.git')) && !dry) {
    const run = (args) => spawnSync('git', ['-C', vault, ...args], { encoding: 'utf8' });
    run(['init', '-q']);
    run(['add', '-A']);
    run(['-c', 'user.name=agent-vault', '-c', 'user.email=agent-vault@localhost', 'commit', '-q', '-m', 'Initial vault']);
    say('Vault git repository initialised.');
  }
}

function installEngine(engine, vault, version, say, put, backup, dry) {
  let changed = 0;
  for (const f of ENGINE_FILES) {
    const next = fs.readFileSync(path.join(ROOT, 'engine', f), 'utf8');
    const dst = path.join(engine, f);
    if (readText(dst) === next.replace(/^﻿/, '')) continue;
    backup(dst);
    put(dst, next);
    changed++;
  }
  const cfgFile = path.join(engine, 'config.json');
  const raw = readText(cfgFile);
  let cfg;
  try { cfg = raw ? JSON.parse(raw) : null; } catch { throw new Error(`${cfgFile} is not valid JSON; fix it and rerun.`); }
  if (!cfg) {
    cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'engine', 'config.example.json'), 'utf8'));
    cfg.vault = vault;
    put(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
    say(`Wrote ${cfgFile}.`);
  } else if (!cfg.vault || !same(cfg.vault, vault)) {
    backup(cfgFile);
    cfg.vault = vault;
    put(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
    say(`Updated vault path in ${cfgFile}.`);
  }
  if ((readText(path.join(engine, 'VERSION')) || '').trim() !== version) put(path.join(engine, 'VERSION'), version + '\n');
  say(`Engine ${engine}: ${changed} file(s) updated (version ${version}).`);
}

function isOurs(cmd, engine) {
  const c = String(cmd || '').replace(/\\/g, '/').toLowerCase();
  return /vault\.js"?\s+hook\s/.test(c) && c.includes(fwd(engine).toLowerCase());
}
function isVaultHook(cmd) { return /vault\.js"?\s+hook\s/.test(String(cmd || '').replace(/\\/g, '/')); }

function mergeHooks(file, desired, engine, say, put, backup, label) {
  const raw = readText(file);
  let doc;
  try { doc = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`${file} is not valid JSON; fix it and rerun.`); }
  doc.hooks = doc.hooks || {};
  let changed = false;
  for (const d of desired) {
    const groups = doc.hooks[d.event] = doc.hooks[d.event] || [];
    const has = groups.some((g) => (g.hooks || []).some((h) => isOurs(h.command, engine) && h.command.includes(` hook ${d.sub} `)));
    if (has) continue;
    for (const g of groups) g.hooks = (g.hooks || []).filter((h) => !(isVaultHook(h.command) && h.command.includes(` hook ${d.sub} `)));
    doc.hooks[d.event] = groups.filter((g) => (g.hooks || []).length);
    doc.hooks[d.event].push(d.group);
    changed = true;
  }
  if (!changed) { say(`${label} hooks already in place: ${file} untouched.`); return; }
  backup(file);
  put(file, JSON.stringify(doc, null, 2) + '\n');
  say(`${label} hooks merged into ${file}.`);
}

function claudeHooks(cmdBase, engine, say, put, backup) {
  const mk = (sub, timeout, matcher) => {
    const group = { hooks: [{ type: 'command', command: `${cmdBase} hook ${sub} --agent claude`, timeout }] };
    if (matcher) group.matcher = matcher;
    return group;
  };
  mergeHooks(path.join(HOME, '.claude', 'settings.json'), [
    { event: 'SessionStart', sub: 'session-start', group: mk('session-start', 20) },
    { event: 'PostToolUse', sub: 'post-tool', group: mk('post-tool', 10, 'Edit|Write|NotebookEdit') },
    { event: 'Stop', sub: 'stop', group: mk('stop', 20) },
  ], engine, say, put, backup, 'Claude Code');
}

function codexHooks(cmdBase, engine, say, put, backup) {
  const win = `node ${path.join(engine, 'vault.js')}`;
  const mk = (sub, timeout, extra, matcher) => {
    const h = { type: 'command', command: `${cmdBase} hook ${sub} --agent codex`, commandWindows: `${win} hook ${sub} --agent codex`, ...extra, timeout };
    const group = { hooks: [h] };
    if (matcher) group.matcher = matcher;
    return group;
  };
  mergeHooks(path.join(HOME, '.codex', 'hooks.json'), [
    { event: 'SessionStart', sub: 'session-start', group: mk('session-start', 20, { statusMessage: 'Loading shared vault', additionalContextLimit: 5000 }) },
    { event: 'PostToolUse', sub: 'post-tool', group: mk('post-tool', 10, {}, 'apply_patch|Edit|Write') },
    { event: 'Stop', sub: 'stop', group: mk('stop', 20, {}) },
  ], engine, say, put, backup, 'Codex');
}

function instructions(file, tplName, vault, engine, force, say, put, backup) {
  const tpl = fs.readFileSync(path.join(ROOT, 'agents', tplName), 'utf8')
    .split('{{VAULT}}').join(vault).split('{{ENGINE}}').join(fwd(engine)).trim();
  const block = `${START}\n${tpl}\n${END}`;
  const cur = readText(file);
  if (cur === null) { put(file, block + '\n'); say(`Created ${file}.`); return; }
  const a = cur.indexOf(START), b = cur.indexOf(END);
  if (a !== -1 && b > a) {
    const next = cur.slice(0, a) + block + cur.slice(b + END.length);
    if (next === cur) { say(`${file} already up to date.`); return; }
    backup(file); put(file, next); say(`Updated vault block in ${file}.`); return;
  }
  if (/^#\s*Shared vault/m.test(cur) && !force) {
    say(`${file} already has hand-written vault instructions: left as is (use --force-instructions to add the managed block).`);
    return;
  }
  backup(file);
  put(file, cur.replace(/\s*$/, '') + (cur.trim() ? '\n\n' : '') + block + '\n');
  say(`Added vault block to ${file}.`);
}

function verify(engine, vault) {
  const r = spawnSync(process.execPath, [path.join(engine, 'vault.js'), 'context', vault], { encoding: 'utf8', env: { ...process.env, AGENT_VAULT_HOME: engine }, timeout: 30000 });
  if (r.status !== 0) throw new Error(`Verification failed (vault.js context exited ${r.status}):\n${r.stderr || r.stdout}`);
  console.log('Verification passed: vault.js context runs.');
}

try { main(); } catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }
