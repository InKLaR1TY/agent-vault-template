'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync, spawn } = require('child_process');

const IGNORE_LINES = ['.obsidian/workspace*.json', '_system/paths.local.json'];
const ATTR_LINES = ['*.md merge=union'];
const BIG_FILE = 50 * 1024 * 1024;
const PRIVACY_TTL = 6 * 3600 * 1000;
const LOCK_TTL = 90 * 1000;

module.exports = function syncFor({ VAULT, BASE, CFG, registry }) {
  const git = CFG.git || 'git';
  const stateDir = path.join(BASE, 'state');
  const stateFile = path.join(stateDir, 'sync.json');
  const lockFile = path.join(stateDir, 'sync.lock');
  const cfgFile = path.join(BASE, 'config.json');
  const ident = ['-c', 'user.name=agent-vault', '-c', 'user.email=agent-vault@localhost'];

  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return d; } };
  const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n', 'utf8'); };
  const cfg = () => readJson(cfgFile, CFG).sync || null;
  const enabled = () => { const s = cfg(); return !!(s && s.enabled); };
  const remoteName = () => (cfg() && cfg().remote) || 'origin';
  const run = (args, ms) => spawnSync(git, ['-C', VAULT, ...args], { encoding: 'utf8', timeout: ms || 15000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  const out = (r) => (r.stdout || '').trim();
  const record = (ok, msg) => { const s = readJson(stateFile, {}); writeJson(stateFile, { ...s, at: new Date().toISOString(), ok, msg }); return ok ? '' : msg; };

  function branch() {
    const r = run(['rev-parse', '--abbrev-ref', 'HEAD']);
    return r.status === 0 ? out(r) : 'main';
  }

  function remoteUrl() {
    const r = run(['remote', 'get-url', remoteName()]);
    return r.status === 0 ? out(r) : '';
  }

  function ghPath() {
    if (process.env.AGENT_VAULT_GH) return process.env.AGENT_VAULT_GH === 'none' ? null : process.env.AGENT_VAULT_GH;
    const names = process.platform === 'win32' ? ['gh.exe', 'gh'] : ['gh'];
    const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const extra = process.platform === 'win32'
      ? [path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links'), 'C:\\Program Files\\GitHub CLI']
      : ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
    for (const d of dirs.concat(extra)) for (const n of names) { const f = path.join(d, n); if (fs.existsSync(f)) return f; }
    return null;
  }

  function githubSlug(url) {
    const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url || '');
    return m ? `${m[1]}/${m[2]}` : null;
  }

  function isPrivate(force) {
    const slug = githubSlug(remoteUrl());
    if (!slug) return true;
    const gh = ghPath();
    if (!gh) return true;
    const st = readJson(stateFile, {});
    if (!force && st.privateCheckedAt && Date.now() - st.privateCheckedAt < PRIVACY_TTL && st.privateSlug === slug) return st.private !== false;
    const r = spawnSync(gh, ['repo', 'view', slug, '--json', 'isPrivate', '-q', '.isPrivate'], { encoding: 'utf8', timeout: 12000, windowsHide: true });
    if (r.status !== 0) return true;
    const priv = out(r) !== 'false';
    writeJson(stateFile, { ...readJson(stateFile, {}), privateCheckedAt: Date.now(), privateSlug: slug, private: priv });
    return priv;
  }

  function guard() {
    if (!enabled()) return 'off';
    if (!remoteUrl()) return 'sync is enabled but the vault has no git remote';
    if (!isPrivate(false)) {
      const s = cfg();
      writeJson(cfgFile, { ...readJson(cfgFile, {}), sync: { ...s, enabled: false } });
      return 'SYNC DISABLED: the remote repository is public. The vault holds personal notes. Make the repository private, then run: sync enable';
    }
    return '';
  }

  function behindCount(br) {
    const r = run(['rev-list', '--count', `HEAD..${remoteName()}/${br}`]);
    return r.status === 0 ? Number(out(r)) : 0;
  }

  function aheadCount(br) {
    const r = run(['rev-list', '--count', `${remoteName()}/${br}..HEAD`]);
    if (r.status === 0) return Number(out(r));
    const all = run(['rev-list', '--count', 'HEAD']);
    return all.status === 0 ? Number(out(all)) : 0;
  }

  function merge(br) {
    const m = run([...ident, 'merge', '--no-edit', `${remoteName()}/${br}`], 20000);
    if (m.status === 0) return '';
    run(['merge', '--abort']);
    return `merge with the remote failed: ${(m.stderr || m.stdout || '').trim().split(/\r?\n/)[0] || 'conflict'}. The vault was left unchanged; resolve with: node vault.js sync pull`;
  }

  function pull() {
    const g = guard();
    if (g === 'off') return '';
    if (g) return record(false, g);
    const r = remoteName();
    const f = run(['fetch', '--quiet', r], 12000);
    if (f.status !== 0) return record(false, 'could not reach the remote (offline?); working locally');
    const br = branch();
    if (!behindCount(br)) return record(true, 'up to date');
    const err = merge(br);
    return err ? record(false, err) : record(true, 'pulled changes from the remote');
  }

  function pushNow() {
    const g = guard();
    if (g === 'off') return '';
    if (g) return record(false, g);
    const r = remoteName();
    const br = branch();
    run(['fetch', '--quiet', r], 12000);
    if (behindCount(br)) { const err = merge(br); if (err) return record(false, err); }
    if (!aheadCount(br)) return record(true, 'nothing to push');
    const p = run(['push', '--quiet', '-u', r, `HEAD:${br}`], 30000);
    if (p.status !== 0) return record(false, `push failed: ${(p.stderr || '').trim().split(/\r?\n/).pop()}`);
    return record(true, 'pushed');
  }

  function withLock(fn) {
    fs.mkdirSync(stateDir, { recursive: true });
    try {
      const age = Date.now() - fs.statSync(lockFile).mtimeMs;
      if (age < LOCK_TTL) return 'busy';
    } catch { /* no lock */ }
    fs.writeFileSync(lockFile, String(process.pid));
    try { return fn(); } finally { try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ } }
  }

  function push() { return withLock(pushNow); }

  function pushInBackground(script) {
    if (!enabled()) return;
    if (!aheadCount(branch())) return;
    const child = spawn(process.execPath, [script, 'sync', 'push', '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, AGENT_VAULT_HOME: BASE } });
    child.unref();
  }

  function writeLines(file, lines) {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '';
    const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
    const add = lines.filter((l) => !have.has(l));
    if (!add.length) return false;
    fs.writeFileSync(file, cur.replace(/\s*$/, '') + (cur.trim() ? '\n' : '') + add.join('\n') + '\n', 'utf8');
    return true;
  }

  function relaxIgnore() {
    const file = path.join(VAULT, '.gitignore');
    const keep = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && /workspace|paths\.local/.test(l)) : [];
    fs.writeFileSync(file, Array.from(new Set(keep.concat(IGNORE_LINES))).join('\n') + '\n', 'utf8');
  }

  function bigFiles() {
    const r = run(['ls-files', '-co', '--exclude-standard'], 60000);
    return out(r).split(/\r?\n/).filter(Boolean).filter((f) => { try { return fs.statSync(path.join(VAULT, f)).size > BIG_FILE; } catch { return false; } });
  }

  function enableConfig(remote) {
    const all = readJson(cfgFile, {});
    writeJson(cfgFile, { ...all, sync: { enabled: true, remote: remote || 'origin' } });
  }

  function prepare(say) {
    relaxIgnore();
    writeLines(path.join(VAULT, '.gitattributes'), ATTR_LINES);
    if (registry.enableSplit()) say('Project paths moved to _system/paths.local.json (stays on this computer).');
    run(['rm', '-r', '--cached', '-q', '--ignore-unmatch', '_system/paths.local.json', '.obsidian/workspace.json']);
    run(['add', '-A'], 60000);
    run([...ident, 'commit', '-q', '-m', 'sync setup'], 30000);
  }

  function init(o, say) {
    if (!fs.existsSync(path.join(VAULT, '.git'))) throw new Error('The vault is not a git repository.');
    const big = bigFiles();
    if (big.length) throw new Error(`These files are over 50 MB and GitHub may reject them; move them out of the vault first:\n${big.join('\n')}`);
    const name = o.remote || 'origin';
    if (o.url) {
      const has = run(['remote', 'get-url', name]);
      run(has.status === 0 ? ['remote', 'set-url', name, o.url] : ['remote', 'add', name, o.url]);
    } else if (!remoteUrl()) {
      const gh = ghPath();
      if (!gh) throw new Error('GitHub CLI (gh) is not installed. Run install.js with --sync, or pass --url <git url>.');
      const repo = o.repo || 'ai-vault';
      say(`Creating private repository ${repo} on GitHub.`);
      const c = spawnSync(gh, ['repo', 'create', repo, '--private', '--source', VAULT, '--remote', name], { encoding: 'utf8', timeout: 60000, windowsHide: true });
      if (c.status !== 0) throw new Error(`gh repo create failed: ${(c.stderr || c.stdout || '').trim()}`);
    }
    if (!isPrivate(true)) throw new Error('The remote repository is public. Refusing to sync personal notes to it.');
    prepare(say);
    enableConfig(name);
    const br = branch();
    const p = run(['push', '-u', name, `HEAD:${br}`], 120000);
    if (p.status !== 0) throw new Error(`First push failed: ${(p.stderr || '').trim()}`);
    record(true, 'initial push done');
    say(githubSlug(remoteUrl()) ? `Vault pushed to private repository ${githubSlug(remoteUrl())}.` : `Vault pushed to ${remoteUrl()}.`);
  }

  function enable(say) {
    if (!remoteUrl()) throw new Error('The vault has no git remote.');
    if (!isPrivate(true)) throw new Error('The remote repository is public. Refusing to sync personal notes to it.');
    prepare(say);
    enableConfig(remoteName());
    record(true, 'sync enabled');
    say('Sync enabled.');
  }

  function disable() {
    const all = readJson(cfgFile, {});
    writeJson(cfgFile, { ...all, sync: { ...(all.sync || {}), enabled: false } });
  }

  function status() {
    const s = cfg();
    if (!s || !s.enabled) return `Sync: off${s ? ' (configured but disabled)' : ''}`;
    const st = readJson(stateFile, {});
    const br = branch();
    const lines = [
      `Sync: on, remote ${githubSlug(remoteUrl()) || remoteUrl() || 'none'}`,
      `Branch ${br}: ${aheadCount(br)} commit(s) to push, ${behindCount(br)} to pull (as of the last fetch)`,
      `Last attempt: ${st.at ? `${st.at} ${st.ok ? 'ok' : 'FAILED'}: ${st.msg}` : 'never'}`,
    ];
    return lines.join('\n');
  }

  return { enabled, pull, push, pushInBackground, init, enable, disable, status, ghPath };
};
