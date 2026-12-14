#!/usr/bin/env node
// Shared Obsidian vault for Claude Code and Codex: hooks, project registry, task delegation.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync, spawn } = require('child_process');

const HOME = os.homedir();
const BASE = process.env.AGENT_VAULT_HOME || __dirname;
const CFG = readJson(path.join(BASE, 'config.json'), {});
const VAULT = process.env.AGENT_VAULT_DIR || CFG.vault;
if (!VAULT) { console.error('Vault path is not set. Run install.js or set "vault" in config.json next to vault.js.'); process.exit(1); }
const STATE = path.join(BASE, 'state');
const LIMITS = { profile: 40, card: 50, decisions: 60 };
const NAG_EVERY_MS = 10 * 60 * 1000;
const DONE_TASK_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_CONTEXT = 9000;
const MAX_PRINT = 12000;
const MAX_PARALLEL = CFG.maxParallel || 2;
const DEFAULT_LEVELS = {
  easy: { model: 'gpt-6-luna', effort: 'low' },
  normal: { model: 'gpt-6.2-sol', effort: 'medium' },
  hard: { model: 'gpt-6.2-astra', effort: 'high' },
  visual: { model: 'gpt-6.1-terra', effort: 'medium' },
};
const BOOL_FLAGS = new Set(['async', 'inplace', 'force', 'discard', 'raw', 'exact', 'all', 'write', 'quiet', 'any', 'no-token', 'show-link', 'background', 'review', 'worktree', 'resume']);
const REG = require('./registry')(VAULT);
const S = require('./sync')({ VAULT, BASE, CFG, registry: REG });
const X = require('./extras')({ VAULT, BASE: __dirname, STATE });

function read(f) { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } }
function readJson(f, d) { try { return JSON.parse(read(f)); } catch { return d; } }
function write(f, s) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, 'utf8'); }
function ls(d) { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } }
function mtime(f) { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }
function norm(p) { return path.resolve(p).replace(/[\\/]+$/, '').toLowerCase(); }
function inside(child, parent) { const c = norm(child), p = norm(parent); return c === p || c.startsWith(p + path.sep); }
function rel(f) { return path.relative(VAULT, f).split(path.sep).join('/'); }
function projectDir(slug) { return path.join(VAULT, 'projects', slug); }
function today() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function ascii(s, n) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, n) || 'task'; }

// Folders that never become projects.
function isThrowaway(dir) {
  const d = norm(dir);
  if (d === norm(path.parse(d).root) || d === norm(HOME)) return true;
  const exact = ['Desktop', 'Documents', 'Downloads'].map((n) => path.join(HOME, n));
  if (exact.some((e) => d === norm(e))) return true;
  const trees = [process.env.AGENT_VAULT_TESTING ? null : os.tmpdir(), path.join(HOME, 'AppData'), path.join(HOME, '.claude'), path.join(HOME, '.codex'),
    path.join(HOME, 'Documents', 'Codex'), path.join(HOME, 'Downloads'), BASE, VAULT, process.env.WINDIR || 'C:\\Windows'];
  return trees.filter(Boolean).some((t) => inside(d, t));
}

function registry() { return REG.read(); }

const pathsOf = (p) => [p.path, ...(p.also || [])].filter(Boolean);

function findProject(cwd) {
  let best = null;
  for (const [slug, p] of Object.entries(registry())) {
    for (const pp of pathsOf(p)) {
      if (inside(cwd, pp) && (!best || pp.length > best.len)) best = { slug, path: p.path, len: pp.length };
    }
  }
  return best;
}

function rootOf(cwd) {
  let d = path.resolve(cwd);
  while (!isThrowaway(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.resolve(cwd);
}

function register(cwd, exact, forcedSlug, also) {
  const found = exact
    ? Object.entries(registry()).filter(([, p]) => pathsOf(p).some((x) => norm(x) === norm(cwd))).map(([slug, p]) => ({ slug, path: p.path }))[0]
    : findProject(cwd);
  if (found) {
    if (also && also.length) {
      const reg = registry();
      const cur = reg[found.slug].also || [];
      const add = also.filter((a) => !pathsOf(reg[found.slug]).some((x) => norm(x) === norm(a)));
      if (add.length) { reg[found.slug].also = cur.concat(add); REG.write(reg); }
    }
    return found;
  }
  if (isThrowaway(cwd)) return null;
  const root = exact ? path.resolve(cwd) : rootOf(cwd);
  const clean = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'project';
  const reg = registry();
  const free = (s) => !reg[s] || (!reg[s].path && !reg[s].about);
  let slug = forcedSlug && free(forcedSlug) ? forcedSlug : clean(path.basename(root));
  if (!free(slug)) slug = clean(path.basename(path.dirname(root)) + '-' + path.basename(root));
  for (let i = 2; !free(slug); i++) slug = clean(path.basename(root)) + '-' + i;
  reg[slug] = { ...(reg[slug] || {}), path: root, created: (reg[slug] && reg[slug].created) || today() };
  if (also && also.length) reg[slug].also = also;
  REG.write(reg);
  const dir = projectDir(slug);
  for (const sub of ['tasks', 'assets']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  fs.mkdirSync(path.join(VAULT, 'my-notes', slug), { recursive: true });
  if (!fs.existsSync(path.join(dir, 'card.md'))) {
    write(path.join(dir, 'card.md'), `# ${slug}\nPath: ${root}\nUpdated: ${today()}\n\n## Goal\n\n## Stack & commands\n\n## Current state\n\n## Open issues\n\n## Next\n`);
  }
  if (!fs.existsSync(path.join(dir, 'decisions.md'))) {
    write(path.join(dir, 'decisions.md'), `# ${slug}: decisions & gotchas (only ones still valid)\n`);
  }
  return { slug, path: root };
}

function title(f) {
  const lines = read(f).split(/\r?\n/);
  let i = 0;
  if (lines[0] === '---') { i = lines.indexOf('---', 1) + 1; }
  const l = lines.slice(i).find((x) => x.trim());
  return (l || '(empty)').replace(/^#+\s*/, '').slice(0, 90);
}

function mdFiles(dir, deep) {
  let out = [];
  for (const e of ls(dir)) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (deep) out = out.concat(mdFiles(f, deep)); }
    else if (e.name.toLowerCase().endsWith('.md')) out.push(f);
  }
  return out;
}

function userNotes(slug) {
  const root = path.join(VAULT, 'my-notes');
  let files = mdFiles(root, false).concat(mdFiles(path.join(root, 'general'), true));
  if (slug) files = files.concat(mdFiles(path.join(root, slug), true));
  return files.sort((a, b) => mtime(b) - mtime(a));
}

function meta(f, key) {
  const m = read(f).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const k = m && m[1].match(new RegExp('^' + key + ':\\s*(.*)$', 'm'));
  return k ? k[1].trim() : '';
}

function lint(file, max) {
  const lines = read(file).split(/\r?\n/);
  const filled = lines.filter((l) => l.trim());
  const warns = [];
  if (filled.length > max) warns.push(`${rel(file)} has ${filled.length} lines (limit ${max}): compact it now, delete stale or resolved items.`);
  const seen = new Set();
  for (const l of filled) {
    const k = l.trim().toLowerCase();
    if (k.length < 20 || k.startsWith('#')) continue;
    if (seen.has(k)) { warns.push(`${rel(file)} has duplicate lines: merge them.`); break; }
    seen.add(k);
  }
  return warns;
}

function purgeOldTasks(slug) {
  for (const f of mdFiles(path.join(projectDir(slug), 'tasks'), false)) {
    const st = meta(f, 'status');
    const wt = meta(f, 'worktree');
    if ((st === 'done' || st === 'failed') && !(wt && fs.existsSync(wt)) && Date.now() - mtime(f) > DONE_TASK_TTL_MS) fs.rmSync(f, { force: true });
  }
}

// History of the vault, so that deletions are always recoverable.
function snapshot() {
  if (!fs.existsSync(path.join(VAULT, '.git'))) return;
  const git = CFG.git || 'git';
  const run = (args) => spawnSync(git, ['-C', VAULT, ...args], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  const st = run(['status', '--porcelain']);
  if (st.status !== 0 || !st.stdout.trim()) return;
  run(['add', '-A']);
  run(['-c', 'user.name=agent-vault', '-c', 'user.email=agent-vault@localhost', 'commit', '-q', '-m', 'auto snapshot']);
}

function buildContext(proj, agent, sessionId, dry) {
  const seenFile = path.join(STATE, 'seen.json');
  const seen = readJson(seenFile, {});
  const seenKey = `${agent}:${proj ? proj.slug : '-'}`;
  const last = seen[seenKey] || 0;
  const out = [`# Shared vault: ${VAULT}`, '', '## About the user (me/profile.md)', read(path.join(VAULT, 'me', 'profile.md')).trim()];
  const marks = [['Header + user profile', 0]];
  const mark = (label) => marks.push([label, out.length]);
  let warns = lint(path.join(VAULT, 'me', 'profile.md'), LIMITS.profile);
  mark('Vault tools (playbooks, search hint)');
  out.push(...X.toolsBlock(proj && proj.slug));
  mark('Projects without a folder');
  const folderless = Object.entries(registry()).filter(([, p]) => !p.path && p.about);
  if (folderless.length) {
    out.push('', '## Projects without a folder (read projects/<slug>/card.md when the task is about them)');
    for (const [slug, p] of folderless) out.push(`- ${slug}: ${p.about}`);
  }

  let cardAt = -1;
  if (proj) {
    if (!dry) purgeOldTasks(proj.slug);
    const dir = projectDir(proj.slug);
    const card = path.join(dir, 'card.md');
    const dec = path.join(dir, 'decisions.md');
    mark('Handoff, previous session, detail files');
    try { out.push(...X.projectBlock(proj.slug, sessionId)); } catch (e) { out.push('', 'Vault: could not read handoff or session list: ' + e.message); }
    mark('Project card');
    out.push('', `## Project "${proj.slug}" (${rel(card)})`);
    cardAt = out.push(read(card).trim()) - 1;
    mark('Decisions and archive pointers');
    const n = read(dec).split(/\r?\n/).filter((l) => l.trim()).length;
    if (n > 1) out.push('', `Decisions and gotchas: ${rel(dec)} (${n} lines). Read it before changing design or debugging.`);
    if (fs.existsSync(path.join(dir, 'cloud-project.md'))) out.push(`Claude cloud project (claude.ai/code) behind this folder: ${rel(path.join(dir, 'cloud-project.md'))}.`);
    if (fs.existsSync(path.join(dir, 'archive.md'))) out.push(`Imported history of past chats: ${rel(path.join(dir, 'archive.md'))} (open only when you need background the card lacks).`);
    warns = warns.concat(lint(card, LIMITS.card), lint(dec, LIMITS.decisions));
    const all = mdFiles(path.join(dir, 'tasks'), false);
    mark('Open tasks addressed to the agent');
    const mine = all.filter((f) => meta(f, 'to') === agent && meta(f, 'status') === 'open');
    if (mine.length) out.push('', '## Open tasks addressed to you', ...mine.map((f) => `- ${rel(f)} (from ${meta(f, 'from')}${meta(f, 'tags') ? ', tags ' + meta(f, 'tags') : ''}): ${title(f)}`));
    mark('Delegated tasks');
    const sent = all.filter((f) => meta(f, 'from') === agent && ['queued', 'running', 'done', 'failed'].includes(meta(f, 'status')));
    if (sent.length) {
      out.push('', `## Tasks you delegated (read a result: node "${path.join(BASE, 'vault.js').replace(/\\/g, '/')}" result <id>; delete the task file once consumed)`);
      for (const f of sent) {
        const wt = meta(f, 'worktree');
        out.push(`- ${path.basename(f, '.md')} [${meta(f, 'status')}${wt && fs.existsSync(wt) ? ', branch ' + meta(f, 'branch') + ' not merged' : ''}${meta(f, 'tags') ? ', tags ' + meta(f, 'tags') : ''}]: ${title(f)}`);
      }
    }
  } else {
    mark('No-project notice');
    out.push('', 'No project card for this folder yet. One is created automatically after files are edited here.');
  }

  mark("User's own notes list");
  const notes = userNotes(proj && proj.slug);
  if (notes.length) {
    out.push('', "## User's own notes (read-only; open the ones relevant to the task, NEW ones first)");
    for (const f of notes.slice(0, 15)) out.push(`- ${rel(f)}${mtime(f) > last ? ' [NEW]' : ''}: ${title(f)}`);
    if (notes.length > 15) out.push(`- ...and ${notes.length - 15} older notes in my-notes/`);
  }
  mark('Maintenance warnings');
  if (warns.length) out.push('', '## Vault maintenance needed', ...warns.map((w) => '- ' + w));

  if (!dry) { seen[seenKey] = Date.now(); write(seenFile, JSON.stringify(seen)); }
  let text = out.join('\n');
  if (text.length > MAX_CONTEXT && cardAt >= 0) {
    const keep = Math.max(1200, out[cardAt].length - (text.length - MAX_CONTEXT) - 80);
    if (keep < out[cardAt].length) out[cardAt] = out[cardAt].slice(0, keep) + '\n...(card shortened here: open the file)';
    text = out.join('\n');
  }
  const sections = marks.map(([label, from], i) => {
    const to = i + 1 < marks.length ? marks[i + 1][1] : out.length;
    const chunk = out.slice(from, to);
    return { label, chars: chunk.length ? chunk.join('\n').length + (from > 0 ? 1 : 0) : 0 };
  }).filter((x) => x.chars > 0);
  if (text.length > MAX_CONTEXT) text = text.slice(0, MAX_CONTEXT) + '\n...(truncated: open the files above)';
  return { text, sections, cap: MAX_CONTEXT };
}

function context(cwd, agent, sessionId) { return buildContext(findProject(cwd), agent, sessionId, false).text; }

function stats(o) {
  let proj = null;
  if (o.project) {
    const p = registry()[o.project];
    if (!p) throw new Error('unknown project: ' + o.project);
    proj = { slug: o.project, path: p.path };
  } else proj = findProject(process.cwd());
  const r = buildContext(proj, o.agent || 'claude', 'stats', true);
  return X.stats({ slug: proj && proj.slug, sections: r.sections, total: r.text.length, cap: r.cap, truncated: r.text.length > r.cap });
}

function stateFile(id) { return path.join(STATE, 'session-' + String(id || 'unknown').replace(/[^\w-]/g, '') + '.json'); }

function editedPaths(input) {
  const t = input.tool_input || {};
  const out = [];
  if (t.file_path) out.push(t.file_path);
  if (t.notebook_path) out.push(t.notebook_path);
  const patch = typeof t === 'string' ? t : (t.command || t.input || t.patch || '');
  for (const m of String(patch).matchAll(/\*\*\* (?:Add|Update|Delete) File: (.+)/g)) out.push(m[1].trim());
  return out;
}

function remember(input, agent) {
  if (process.env.AGENT_VAULT_DELEGATED) return;
  const proj = findProject(input.cwd || process.cwd());
  if (proj) X.recordSession(proj.slug, agent, input);
}

function warnSecrets(files) {
  if (process.env.AGENT_VAULT_DELEGATED) return;
  let msg = '';
  try { msg = X.secretWarning(files.filter((p) => inside(p, VAULT))); } catch { return; }
  if (msg) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: msg } }));
}

function hookPostTool(input) {
  const cwd = input.cwd || process.cwd();
  const all = editedPaths(input).map((p) => path.resolve(cwd, p));
  warnSecrets(all);
  const real = all.filter((p) => !isThrowaway(p));
  if (!real.length) return;
  const f = stateFile(input.session_id);
  const s = readJson(f, {});
  if (!s.dirtySince) s.dirtySince = Date.now() - 1000;
  s.file = real[0];
  write(f, JSON.stringify(s));
}

function refreshPhoneTags() {
  try { return X.T.phoneTags(); } catch { return ''; }
}

function hookStop(input) {
  if (process.env.AGENT_VAULT_DELEGATED) return;
  refreshPhoneTags();
  snapshot();
  try { S.pushInBackground(__filename); } catch { /* sync must never break the hook */ }
  const f = stateFile(input.session_id);
  const s = readJson(f, {});
  if (!s.dirtySince) return;
  const cwd = input.cwd || process.cwd();
  const proj = register(isThrowaway(cwd) ? path.dirname(s.file) : cwd);
  if (!proj) return;
  const dir = projectDir(proj.slug);
  const card = path.join(dir, 'card.md');
  const untouched = /## Goal\s+## Stack/.test(read(card));
  const saved = !untouched && Math.max(mtime(card), mtime(path.join(dir, 'decisions.md'))) >= s.dirtySince;
  // Saved, or already reminded and the agent judged there is nothing to save.
  if (saved || (input.stop_hook_active && s.nagged >= s.dirtySince)) { delete s.dirtySince; write(f, JSON.stringify(s)); return; }
  if (input.stop_hook_active || Date.now() - (s.nagged || 0) < NAG_EVERY_MS) return;
  s.nagged = Date.now();
  write(f, JSON.stringify(s));
  const reason = `Vault auto-save: project files changed but ${rel(card)} is not updated. `
    + `Update it now (${card}) following the vault rules: edit lines in place, delete resolved issues and finished items, no duplicates; `
    + `put lasting decisions/gotchas in decisions.md. If nothing durable changed, say so in one line and finish.`;
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}

// ---------------------------------------------------------------- delegation

function parseTask(f) {
  const t = read(f);
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fm = {};
  if (m) for (const l of m[1].split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) fm[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  const body = m ? m[2] : t;
  const cut = body.indexOf('\n## Result');
  const brief = (cut < 0 ? body : body.slice(0, cut)).trim();
  const result = cut < 0 ? '' : body.slice(cut + 1).trim();
  const heading = brief.split(/\r?\n/)[0].replace(/^#+\s*/, '');
  return { fm, brief, result, heading, body: brief.split(/\r?\n/).slice(1).join('\n').trim() };
}

function saveTask(f, fm, brief, result) {
  const head = Object.entries(fm).map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`).join('\n');
  write(f, `---\n${head}\n---\n${brief.trim()}\n${result ? '\n' + result.trim() + '\n' : ''}`);
}

function findTask(id) {
  const name = id.replace(/\.md$/, '');
  for (const d of ls(path.join(VAULT, 'projects'))) {
    const f = path.join(VAULT, 'projects', d.name, 'tasks', name + '.md');
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function git(root, args, opts) {
  return spawnSync(CFG.git || 'git', ['-C', root, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, ...opts });
}
const gitIdent = ['-c', 'user.name=agent-vault', '-c', 'user.email=agent-vault@localhost'];

function availableModels() {
  const j = readJson(path.join(HOME, '.codex', 'models_cache.json'), {});
  return (j.models || []).map((m) => m.slug);
}

function resolveModel(fm) {
  const levels = { ...DEFAULT_LEVELS, ...(CFG.levels || {}) };
  const lv = levels[fm.level || 'normal'] || levels.normal;
  let model = fm.model || lv.model;
  const effort = fm.effort || lv.effort;
  const have = availableModels();
  if (have.length && !have.includes(model)) model = (CFG.fallback || ['gpt-6.2-sol', 'gpt-6.1-sol']).find((m) => have.includes(m)) || '';
  return { model, effort };
}

function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }

function acquireSlot(id) {
  const dir = path.join(STATE, 'running');
  fs.mkdirSync(dir, { recursive: true });
  const deadline = Date.now() + 40 * 60 * 1000;
  for (;;) {
    let alive = 0;
    for (const e of ls(dir)) {
      const f = path.join(dir, e.name);
      const pid = (readJson(f, {}) || {}).pid;
      if (pid && pidAlive(pid) && e.name !== id + '.json') alive++; else if (e.name !== id + '.json') fs.rmSync(f, { force: true });
    }
    if (alive < MAX_PARALLEL) { write(path.join(dir, id + '.json'), JSON.stringify({ pid: process.pid })); return; }
    if (Date.now() > deadline) throw new Error('timed out waiting for a free Codex slot');
    sleep(4000);
  }
}
function releaseSlot(id) { fs.rmSync(path.join(STATE, 'running', id + '.json'), { force: true }); }

function addWorktree(root, id, slug) {
  if (!fs.existsSync(path.join(root, '.git'))) throw new Error('kind=code needs a git repository. Use --inplace to let Codex edit the folder directly (no undo without git).');
  const dirty = git(root, ['status', '--porcelain', '--untracked-files=no']).stdout.trim();
  if (dirty) throw new Error('The working tree has uncommitted changes, so a clean branch copy would miss them. Commit or stash first, or use --inplace.');
  const base = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  const branch = 'codex/' + ascii(id, 60);
  const dir = path.join(BASE, 'worktrees', ascii(slug, 20) + '-' + ascii(id, 60));
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const r = git(root, ['worktree', 'add', '-q', '-b', branch, dir, base]);
  if (r.status !== 0) throw new Error('git worktree failed: ' + (r.stderr || '').trim());
  for (const heavy of ['node_modules', '.venv', 'venv', 'vendor']) {
    const src = path.join(root, heavy);
    if (fs.existsSync(src) && !fs.existsSync(path.join(dir, heavy))) { try { fs.symlinkSync(src, path.join(dir, heavy), 'junction'); } catch { /* optional */ } }
  }
  return { dir, branch, base };
}

function runVerify(cmd, cwd) {
  const r = spawnSync(cmd, { shell: true, cwd, encoding: 'utf8', timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  return { ok: r.status === 0, out: out.slice(-3000) };
}

function wrapPrompt(fm, t, workDir, assets, stamp) {
  const kind = fm.kind || 'files';
  const rules = [
    'You were delegated this task by Claude Code, the lead agent. Work autonomously: do not ask questions, make sensible assumptions and list them in the report. Do not delegate further.',
    'Never run git commit, push, checkout, merge or reset, and never deploy or publish anything.',
  ];
  if (kind === 'code') rules.push(`Work only inside ${workDir}. Implement the task, keep the change within its scope, and run the relevant checks yourself when you can.`);
  if (kind === 'analysis') rules.push(`This is read-only analysis of ${workDir}. Do not modify any file.`);
  if (kind === 'files') rules.push(`Save every file you produce into "${assets}" with the filename prefix "${stamp}-". For images use your built-in image generation, then copy the result there.`);
  if (fm.raw === 'true') {
    rules.push('Your final message is parsed by a script: follow the output format given in the TASK exactly and add nothing before or after it.');
  } else {
    rules.push('Your final message is the only thing Claude will read, so make it a complete report:',
      '1. Result: what was done or found, stated first.',
      '2. Details: everything Claude needs to rely on it without re-checking: changes per file, findings with file:line, numbers, exact error messages, commands run and their outcome.',
      '3. Assumptions and open questions.',
      'Compress the wording hard (no filler, no restating the task, no pleasantries) but never drop a fact, finding, path, number or error text to save space. There is no length limit.');
  }
  return `${rules.join('\n')}\n\nTASK: ${t.heading}\n${t.body}`;
}

const LIMIT_RE = /usage limit|rate limit|quota|too many requests|credits? (balance|exhausted|have run out)|try again (at|in|later)/i;
const LIMIT_FILE = path.join(STATE, 'codex-limit.json');

function limitNote(err) {
  const min = CFG.limitCooldownMin || 30;
  write(LIMIT_FILE, JSON.stringify({ until: Date.now() + min * 60000, err: String(err).slice(0, 300) }));
  return `CODEX LIMIT REACHED: ${String(err).trim().slice(-300)}\nNo new Codex jobs will start for ${min} minutes. Do this work yourself or tell the user; do not retry blindly.`;
}

function runCodex(fm, prompt, cwd, sandbox, extraDirs, attach) {
  const { model, effort } = resolveModel(fm);
  const js = CFG.codexJs || path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const last = path.join(os.tmpdir(), `vault-${ascii(fm.id || 'x', 40)}-${Date.now()}.txt`);
  const args = [js, 'exec', '-s', sandbox, '--skip-git-repo-check', '-C', cwd, '-o', last];
  if (model) args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort="${effort}"`);
  for (const d of extraDirs || []) args.push('--add-dir', d);
  for (const a of attach || []) args.push('--image=' + a);
  const env = { ...process.env, AGENT_VAULT_DELEGATED: '1' };
  const r = spawnSync(process.execPath, args, { input: prompt, encoding: 'utf8', env, timeout: 30 * 60 * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const answer = read(last).trim();
  fs.rmSync(last, { force: true });
  const err = r.status === 0 ? '' : String((r.error && r.error.message) || r.stderr || 'no output').slice(-1500);
  const ok = r.status === 0 && !!answer;
  const why = err || (answer ? '' : 'Codex returned no final message');
  return { ok, answer, err: why, model, effort, limit: !ok && LIMIT_RE.test(why + ' ' + (r.stdout || '').slice(-600)) };
}

function runTask(file) {
  const t = parseTask(file);
  const fm = t.fm;
  const id = path.basename(file, '.md');
  fm.id = id;
  const slug = path.basename(path.dirname(path.dirname(file)));
  const assets = path.join(projectDir(slug), 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const kind = fm.kind || 'files';
  const root = fm.project && fs.existsSync(fm.project) ? fm.project : projectDir(slug);
  const stamp = id.slice(0, 14);
  const attach = (fm.attach || '').split(',').map((s) => s.trim()).filter(Boolean);
  const lines = [];
  let ok = false, report = '';

  try {
    const cool = fm.to === 'codex' ? readJson(LIMIT_FILE, {}) : {};
    if (cool.until > Date.now()) {
      throw new Error(`CODEX LIMIT: it was reached recently ("${cool.err}"). Skipped without starting Codex; retry after ${new Date(cool.until).toLocaleTimeString()} or do the work yourself.`);
    }
    acquireSlot(id);
    fm.status = 'running';
    fm.started = new Date().toISOString();
    saveTask(file, fm, t.brief, '');

    if (fm.to === 'claude') {
      const r = spawnSync(CFG.claude || 'claude', ['-p'], { input: `You were delegated a task by Codex through the shared vault. Answer with the result only; do not delegate it further.\n\nTASK: ${t.heading}\n${t.body}`, encoding: 'utf8', cwd: projectDir(slug), env: { ...process.env, AGENT_VAULT_DELEGATED: '1' }, timeout: 15 * 60 * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
      report = (r.stdout || '').trim() || String(r.stderr || (r.error && r.error.message) || 'no output').slice(-1500);
      ok = r.status === 0 && !!(r.stdout || '').trim();
    } else if (kind === 'code') {
      let work = root, wt = null;
      if (fm.inplace === 'true') {
        lines.push('mode: in place (no branch)');
      } else {
        wt = addWorktree(root, id, slug);
        work = wt.dir;
        fm.worktree = wt.dir; fm.branch = wt.branch; fm.base = wt.base;
        saveTask(file, fm, t.brief, '');
      }
      let res = runCodex(fm, wrapPrompt(fm, t, work, assets, stamp), work, 'workspace-write', [], attach);
      let verify = null;
      if (res.ok && fm.verify) {
        verify = runVerify(fm.verify, work);
        if (!verify.ok) {
          lines.push('verify: FAILED on first run, Codex got one more round');
          const again = `${wrapPrompt(fm, t, work, assets, stamp)}\n\nYour previous attempt was already applied in the folder. The check "${fm.verify}" failed with:\n${verify.out}\nFix the cause (do not weaken or delete tests) and report again, covering both rounds.`;
          const res2 = runCodex(fm, again, work, 'workspace-write', [], attach);
          if (res2.ok) { res = res2; verify = runVerify(fm.verify, work); }
          else if (res2.limit) lines.push(limitNote(res2.err));
        }
      }
      ok = res.ok;
      report = res.ok ? res.answer : (res.limit ? limitNote(res.err) : res.err);
      if (verify && !verify.ok) ok = false;
      lines.unshift(`model: ${res.model || 'default'} / effort: ${res.effort || 'default'}`);
      if (verify) lines.push(`verify "${fm.verify}": ${verify.ok ? 'PASSED' : 'FAILED'}${verify.ok ? '' : '\n' + verify.out}`);
      if (wt) {
        git(work, ['add', '-A']);
        const c = git(work, [...gitIdent, 'commit', '-q', '-m', `codex: ${t.heading}`.slice(0, 120)]);
        const stat = git(work, ['diff', '--stat', wt.base, 'HEAD']).stdout.trim();
        lines.push(c.status === 0 ? `branch: ${wt.branch} (worktree ${wt.dir})\nchanges:\n${stat}` : 'Codex made no file changes.');
        const V = `node "${path.join(BASE, 'vault.js').replace(/\\/g, '/')}"`;
        if (c.status === 0) lines.push(ok ? `to accept: ${V} finish ${id}   |   to drop: ${V} finish ${id} --discard` : `The task did not finish cleanly; the partial work is kept on the branch for review (${V} finish ${id} --force to merge anyway, or --discard).`);
        if (c.status !== 0) { git(root, ['worktree', 'remove', '--force', wt.dir]); git(root, ['branch', '-D', wt.branch]); delete fm.worktree; delete fm.branch; }
      } else {
        lines.push('changes (git status):\n' + (git(root, ['status', '--short']).stdout.trim() || 'none or not a git repo'));
      }
    } else {
      const sandbox = kind === 'analysis' ? 'read-only' : 'workspace-write';
      const cwd = kind === 'analysis' ? root : projectDir(slug);
      const before = new Set(ls(assets).map((e) => e.name));
      const since = Date.now() - 2000;
      const res = runCodex(fm, wrapPrompt(fm, t, cwd, assets, stamp), cwd, sandbox, [], attach);
      if (kind === 'files' && !ls(assets).some((e) => !before.has(e.name))) {
        findNewImages(since).forEach((f, i) => fs.copyFileSync(f, path.join(assets, `${stamp}-${i + 1}${path.extname(f)}`)));
      }
      const files = ls(assets).map((e) => e.name).filter((n) => !before.has(n)).map((n) => path.join(assets, n));
      ok = res.ok || (kind === 'files' && files.length > 0);
      report = res.answer || (res.limit ? limitNote(res.err) : res.err);
      lines.push(`model: ${res.model || 'default'} / effort: ${res.effort || 'default'}`);
      files.forEach((f) => lines.push('file: ' + f));
    }
  } catch (e) {
    ok = false;
    report = String(e.message || e);
  } finally {
    releaseSlot(id);
  }

  fm.status = ok ? 'done' : 'failed';
  fm.finished = new Date().toISOString();
  const embeds = lines.filter((l) => l.startsWith('file: ')).map((l) => `![[${rel(l.slice(6))}]]`);
  const full = `${lines.join('\n')}\n\n${report}`.trim();
  saveTask(file, fm, t.brief, `## Result\n${full}\n${embeds.join('\n')}`);
  snapshot();
  return { ok, text: `status: ${fm.status}\ntask: ${file}\n${full}` };
}

function printResult(text, file) {
  console.log(text.length > MAX_PRINT ? text.slice(0, MAX_PRINT) + `\n...(cut for display; the full report is in ${file})` : text);
}

function delegate(o) {
  if (process.env.AGENT_VAULT_DELEGATED) throw new Error('Delegated agents must not delegate further.');
  const to = o.to;
  if (to !== 'codex' && to !== 'claude') throw new Error('--to must be codex or claude');
  const prompt = o['prompt-file'] ? read(o['prompt-file']) : o.prompt;
  if (!prompt || !o.title) throw new Error('--title and --prompt (or --prompt-file) are required');
  const kind = o.kind || 'files';
  if (!['code', 'analysis', 'files'].includes(kind)) throw new Error('--kind must be code, analysis or files');
  const level = o.level || 'normal';
  if (!{ ...DEFAULT_LEVELS, ...(CFG.levels || {}) }[level]) throw new Error('--level must be easy, normal, hard or visual');
  const cwd = path.resolve(o.project || process.cwd());
  const proj = register(cwd);
  if (!proj && kind === 'code') throw new Error('kind=code needs a real project folder (--project).');
  const slug = proj ? proj.slug : '_general';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const id = stamp + '-' + o.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  const file = path.join(projectDir(slug), 'tasks', id + '.md');
  const fm = { from: to === 'codex' ? 'claude' : 'codex', to, status: 'queued', kind, level, created: new Date().toISOString() };
  if (o.model) fm.model = o.model;
  if (o.effort) fm.effort = o.effort;
  else if (kind === 'files' && !o.level) fm.effort = 'low';
  fm.project = proj ? proj.path : cwd;
  if (o.verify) fm.verify = o.verify;
  if (o.inplace) fm.inplace = 'true';
  if (o.raw) fm.raw = 'true';
  if (o.attach) fm.attach = o.attach;
  const taskTags = o.tags ? X.T.norm(o.tags) : X.T.projectTags(slug);
  if (taskTags.length) fm.tags = taskTags.join(', ');
  saveTask(file, fm, `# ${o.title}\n\n${prompt.trim()}`, '');
  if (o.async) {
    const child = spawn(process.execPath, [__filename, 'run', file], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, AGENT_VAULT_HOME: BASE } });
    child.unref();
    console.log(`queued: ${id}\nfetch the result later: node "${__filename.replace(/\\/g, '/')}" result ${id} (or wait ${id})`);
    return;
  }
  const r = runTask(file);
  printResult(r.text, file);
  if (!r.ok) process.exitCode = 1;
}

function finish(o) {
  const id = o._[1];
  const file = id && findTask(id);
  if (!file) throw new Error('task not found: ' + id);
  const t = parseTask(file);
  const fm = t.fm;
  if (!fm.branch || !fm.worktree) throw new Error('this task has no branch to finish');
  const root = fm.project;
  const done = (msg) => { delete fm.worktree; delete fm.branch; saveTask(file, fm, t.brief, t.result + `\n\n${msg}`); console.log(msg); };
  if (o.discard) {
    git(root, ['worktree', 'remove', '--force', fm.worktree]);
    git(root, ['branch', '-D', fm.branch]);
    return done(`Discarded ${fm.branch}.`);
  }
  if (fm.status !== 'done' && !o.force) throw new Error(`task status is "${fm.status}"; review it or pass --force`);
  const m = git(root, [...gitIdent, 'merge', '--no-ff', '-m', `Merge ${fm.branch}: ${t.heading}`.slice(0, 120), fm.branch]);
  if (m.status !== 0) {
    git(root, ['merge', '--abort']);
    throw new Error('merge failed, nothing changed in the project (commit or stash local changes, or resolve by hand):\n' + (m.stdout + m.stderr).trim());
  }
  git(root, ['worktree', 'remove', '--force', fm.worktree]);
  git(root, ['branch', '-d', fm.branch]);
  done(`Merged ${fm.branch} into the current branch of ${root}.`);
}

function findNewImages(since) {
  const root = path.join(HOME, '.codex', 'generated_images');
  const out = [];
  for (const d of ls(root)) {
    if (!d.isDirectory()) continue;
    for (const e of ls(path.join(root, d.name))) {
      const f = path.join(root, d.name, e.name);
      if (/\.(png|jpe?g|webp)$/i.test(e.name) && mtime(f) >= since) out.push(f);
    }
  }
  return out;
}

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      o[k] = BOOL_FLAGS.has(k) ? true : argv[++i];
    } else o._.push(argv[i]);
  }
  return o;
}

function syncCommand(sub, o) {
  const say = (m) => { if (!o.quiet) console.log(m); };
  if (sub === 'status') { console.log(S.status()); return; }
  if (sub === 'pull') { snapshot(); const w = S.pull(); if (w) { console.error(w); process.exitCode = 1; } else say('Pull done.'); return; }
  if (sub === 'push') { refreshPhoneTags(); snapshot(); const w = S.push(); if (w && w !== 'busy') { console.error(w); process.exitCode = 1; } else say('Push done.'); return; }
  if (sub === 'now') { refreshPhoneTags(); snapshot(); const w = S.pull() || S.push(); if (w && w !== 'busy') { console.error(w); process.exitCode = 1; } else say('Synced.'); return; }
  if (sub === 'init') { snapshot(); S.init({ repo: o.repo, url: o.url, remote: o.remote }, say); return; }
  if (sub === 'enable') { S.enable(say); return; }
  if (sub === 'off') { S.disable(); say('Sync disabled.'); return; }
  throw new Error('usage: sync status|pull|push|now|init [--repo name | --url git-url]|enable|off');
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const [cmd, sub] = o._;
  if (cmd === 'hook') {
    // A broken vault must never break the agent: log and exit quietly.
    try {
      let input = {};
      try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* no stdin */ }
      if (!fs.existsSync(VAULT)) return;
      const agent = o.agent || 'claude';
      if (sub === 'session-start') {
        snapshot();
        const warn = S.pull();
        process.stdout.write(context(input.cwd || process.cwd(), agent, input.session_id) + (warn ? `\n\n## Vault sync\n${warn}\n` : ''));
        remember(input, agent);
      }
      else if (sub === 'post-tool') { hookPostTool(input); remember(input, agent); }
      else if (sub === 'stop') { hookStop(input); remember(input, agent); }
    } catch (e) {
      try { fs.mkdirSync(BASE, { recursive: true }); fs.appendFileSync(path.join(BASE, 'errors.log'), `${new Date().toISOString()} ${sub} ${e.stack}\n`); } catch { /* ignore */ }
    }
    return;
  }
  try {
    if (cmd === 'delegate') return delegate(o);
    if (cmd === 'find') { console.log(o.tag ? X.T.byTag(o.tag, o._.slice(1), o) : X.find(o._.slice(1), o)); return; }
    if (cmd === 'later') { console.log(X.T.later(o)); return; }
    if (cmd === 'office') {
      X.O.command(o).then((out) => { if (out) console.log(out); }).catch((e) => { console.error('error: ' + e.message); process.exitCode = 1; });
      return;
    }
    if (cmd === 'inbox') { console.log(X.I.command(o)); return; }
    if (cmd === 'phone-link') {
      require('./phonelink').run({ vault: VAULT, noToken: !!o['no-token'], showLink: !!o['show-link'], device: typeof o.device === 'string' ? o.device : '' }).catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
      return;
    }
    if (cmd === 'phone-tags') { console.log(X.T.phoneTags()); return; }
    if (cmd === 'tags') { console.log(X.T.tagsReport()); return; }
    if (cmd === 'last') { const p = findProject(process.cwd()); console.log(X.last(sub, o.project || (p && p.slug))); return; }
    if (cmd === 'stats') { console.log(stats(o)); return; }
    if (cmd === 'sync') return syncCommand(sub, o);
    if (cmd === 'audit') { console.log(o.write ? X.writeAudit() : X.audit()); return; }
    if (cmd === 'run') { const r = runTask(sub); if (!process.stdout.isTTY) return; printResult(r.text, sub); return; }
    if (cmd === 'finish') return finish(o);
    if (cmd === 'result' || cmd === 'wait') {
      const file = sub && findTask(sub);
      if (!file) throw new Error('task not found: ' + sub);
      const deadline = Date.now() + (Number(o.timeout) || 1800) * 1000;
      while (cmd === 'wait' && ['queued', 'running'].includes(meta(file, 'status')) && Date.now() < deadline) sleep(5000);
      const t = parseTask(file);
      const st = meta(file, 'status');
      if (['queued', 'running'].includes(st)) { console.log(`status: ${st} (not finished yet)`); return; }
      printResult(`status: ${st}\ntask: ${file}\n${t.result.replace(/^## Result\s*/, '')}`, file);
      return;
    }
    if (cmd === 'status') {
      const proj = findProject(process.cwd());
      const dirs = proj ? [proj.slug] : ls(path.join(VAULT, 'projects')).map((d) => d.name);
      const want = o.tag ? X.T.norm(o.tag) : [];
      const has = (f) => { const t = X.T.norm(meta(f, 'tags')); return !want.length || (o.any ? want.some((x) => t.includes(x)) : want.every((x) => t.includes(x))); };
      for (const s of dirs) for (const f of mdFiles(path.join(projectDir(s), 'tasks'), false)) if (has(f)) console.log(`${s}/${path.basename(f, '.md')} [${meta(f, 'status')}] ${meta(f, 'kind')}/${meta(f, 'level')}${meta(f, 'tags') ? ' tags: ' + meta(f, 'tags') : ''}`);
      return;
    }
    if (cmd === 'register') { const p = register(sub || process.cwd(), o.exact, o.slug, o.also ? o.also.split('|') : null); console.log(p ? `${p.slug} -> ${p.path}` : 'This folder is not eligible to be a project.'); return; }
    if (cmd === 'context') { console.log(context(sub || process.cwd(), o.agent || 'claude')); return; }
  } catch (e) {
    console.error('error: ' + e.message);
    process.exitCode = 1;
    return;
  }
  console.log('usage: vault.js delegate --to codex|claude --title T --prompt P|--prompt-file F [--kind code|analysis|files] [--level easy|normal|hard|visual] [--model M] [--effort E] [--project DIR] [--verify CMD] [--inplace] [--attach f1,f2] [--tags a,b] [--async] | result|wait <id> | finish <id> [--discard|--force] | status [--tag a,b] | register [DIR] | context [DIR] | find <words> [--tag a,b] [--any] [--project slug] [--all] | later [add --text T --tags a,b [--on DATE] | done <id> | tags | due] [--tag a,b] [words] | tags | inbox [show <id> | done <id>] | office [routes|new|board|check|cost|dispatch|status|result|cancel|approve|done|finish] | phone-tags | phone-link [--no-token] [--show-link] [--device NAME] | last [session-id] | audit [--write] | stats [--project slug]');
}

main();
