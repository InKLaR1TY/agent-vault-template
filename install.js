#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const https = require('https');
const http = require('http');

const ROOT = __dirname;
const HOME = os.homedir();
const START = '<!-- agent-vault:start -->';
const END = '<!-- agent-vault:end -->';
const ENGINE_FILES = ['vault.js', 'extras.js', 'registry.js', 'sync.js', 'tags.js', 'inbox.js', 'phonelink.js', 'qr.js', 'office.js'];
const OFFICE_PACKS = ['core', 'product', 'marketing', 'knowledge'];
const OFFICE_MANDATORY = ['core', 'knowledge'];
const OFFICE_LINE = '- Large work (crosses layers, needs the other vendor or an independent review): read `office/director.md` and route it with `V office ...`; small work stays with you.';
const USAGE = `Usage: node install.js --vault <dir> [--engine <dir>] [--agents claude,codex] [--dry-run] [--no-hooks] [--no-instructions] [--force-instructions]
       sync via a private GitHub repo: add --sync [--sync-repo <name>] on the first computer, or --sync-join <owner/name> on another one; consent flags for unattended runs: --yes-install-gh --yes-login (use them only after the user agreed)
       office add-on (optional, ask the user first): add --office [--office-packs core,product,marketing,knowledge] or --no-office; the core and knowledge packs always come with the office
       node install.js --status [--engine <dir>]
       node install.js --check-update [--engine <dir>]
Defaults: engine ${path.join(HOME, '.agent-vault')}, agents claude,codex. Existing vault data is never overwritten.
--status and --check-update ask GitHub for the latest release; set AGENT_VAULT_NO_NETWORK=1 to skip that.`;
const RELEASE_URL = 'https://api.github.com/repos/InKLaR1TY/agent-vault-template/releases/latest';

function parse(argv) {
  const o = { agents: 'claude,codex' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const k = a.slice(2);
    if (['dry-run', 'no-hooks', 'no-instructions', 'force-instructions', 'status', 'check-update', 'help', 'sync', 'yes-install-gh', 'yes-login', 'phone', 'no-token', 'show-link', 'office', 'no-office'].includes(k)) o[k] = true;
    else if (['vault', 'engine', 'agents', 'sync-repo', 'sync-url', 'sync-join', 'device', 'office-packs'].includes(k)) {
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

function parseSemver(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function compareSemver(a, b) {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
function fetchLatestRelease() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    let req;
    const timer = setTimeout(() => { try { req && req.destroy(); } catch {} finish(null); }, 3000);
    try {
      const url = process.env.AGENT_VAULT_RELEASE_URL || RELEASE_URL;
      const lib = /^http:/i.test(url) ? http : https;
      req = lib.get(url, { headers: { 'User-Agent': 'agent-vault-installer', Accept: 'application/vnd.github+json' }, timeout: 3000 }, (res) => {
        if (res.statusCode !== 200) { res.resume(); finish(null); return; }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; if (body.length > 1048576) { req.destroy(); finish(null); } });
        res.on('end', () => {
          try {
            const j = JSON.parse(body);
            finish(j && typeof j.tag_name === 'string' ? { tag: j.tag_name, url: typeof j.html_url === 'string' ? j.html_url : null } : null);
          } catch { finish(null); }
        });
        res.on('error', () => finish(null));
      });
      req.on('timeout', () => { req.destroy(); finish(null); });
      req.on('error', () => finish(null));
    } catch { finish(null); }
  });
}
async function checkUpdate(installed, vault) {
  if (process.env.AGENT_VAULT_NO_NETWORK === '1') return;
  const latest = await fetchLatestRelease();
  const c = latest ? compareSemver(installed, latest.tag) : null;
  if (c === null) { console.log('Update check: unavailable (offline)'); return; }
  if (c >= 0) { console.log(`Update check: up to date (${installed})`); return; }
  const v = latest.tag.replace(/^v/, '');
  const page = latest.url || 'https://github.com/InKLaR1TY/agent-vault-template/releases/latest';
  console.log(`Update check: newer version ${v} is available: ${page}\nDownload the zip, unpack it and rerun: node install.js --vault ${vault || '<same folder>'}`);
}

function main() {
  const o = parse(process.argv.slice(2));
  if (o.help) { console.log(USAGE); return; }
  const engine = path.resolve(o.engine || path.join(HOME, '.agent-vault'));
  const version = (readText(path.join(ROOT, 'VERSION')) || 'unknown').trim();

  if (o.status) {
    const have = (readText(path.join(engine, 'VERSION')) || 'not installed').trim();
    const cfg = readText(path.join(engine, 'config.json'));
    const vaultPath = cfg ? JSON.parse(cfg).vault : 'unknown';
    console.log(`Package version: ${version}\nInstalled engine: ${have} (${engine})\nVault: ${vaultPath}`);
    return checkUpdate(parseSemver(have) ? have : version, cfg ? vaultPath : null);
  }

  if (o['check-update']) {
    const have = (readText(path.join(engine, 'VERSION')) || '').trim();
    const cfg = readText(path.join(engine, 'config.json'));
    let vaultPath = null;
    try { vaultPath = cfg ? JSON.parse(cfg).vault : null; } catch {}
    return checkUpdate(parseSemver(have) ? have : version, vaultPath);
  }

  if (o.phone) return phoneSetup(engine, o);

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

  const wantSync = !!(o.sync || o['sync-join'] || o['sync-url']);
  if (o['sync-join'] && (o.sync || o['sync-url'])) throw new Error('Use only one of --sync, --sync-url and --sync-join.');
  if (o['sync-join']) joinVault(o, vault, say, dry);
  else if (wantSync && !o['sync-url']) ensureGh(o, say, dry);
  const office = officeChoice(o, vault, say, dry);
  installVault(vault, say, dry);
  if (office.install) installOffice(vault, office.packs, version, say, dry);
  installEngine(engine, vault, version, say, put, backup, dry);
  const cmdBase = `node "${fwd(path.join(engine, 'vault.js'))}"`;
  if (!o['no-hooks']) {
    if (agents.includes('claude')) claudeHooks(cmdBase, engine, say, put, backup);
    if (agents.includes('codex')) codexHooks(cmdBase, engine, say, put, backup);
  }
  if (!o['no-instructions']) {
    if (agents.includes('claude')) instructions(path.join(HOME, '.claude', 'CLAUDE.md'), 'CLAUDE.md.template', vault, engine, o['force-instructions'], say, put, backup, office.on);
    if (agents.includes('codex')) instructions(path.join(HOME, '.codex', 'AGENTS.md'), 'AGENTS.md.template', vault, engine, o['force-instructions'], say, put, backup, office.on);
  }
  if (!dry) verify(engine, vault);
  if (wantSync) setupSync(o, vault, engine, say, dry);
  say(`Done. Restart Claude Code and Codex so they pick up the hooks. Codex asks you to trust the new hooks once.`);
}

async function phoneSetup(engine, o) {
  const raw = readText(path.join(engine, 'config.json'));
  let cfg = {};
  try { cfg = raw ? JSON.parse(raw) : {}; } catch { cfg = {}; }
  const phonelink = require('./engine/phonelink.js');
  const app = process.env.AGENT_VAULT_PHONE_APP || phonelink.DEFAULT_APP;
  const repo = cfg.vault ? phonelink.repoOf(cfg.vault) : '';
  const lines = [
    'Phone inbox setup',
    `The app lives at ${app}`,
    'Token (GitHub makes you create it yourself): https://github.com/settings/personal-access-tokens/new',
    `   Repository access: only select repositories, ${repo || '<owner>/<vault-repo>'}. Permissions: Contents, Read and write. Set an expiry date.`,
    'Then run this command in your own terminal: node vault.js phone-link',
    '   It asks for the token (hidden), then shows a QR code. Scan it with the phone camera: the app opens with the repository and token already filled in.',
    '   After that use the Chrome menu, Install app. The token is never written to a file or sent to the app server.',
    'Notes appear in inbox/phone/ of the vault repository; on the computer at the next session start. Tell an agent: sort the inbox.',
  ];
  if (!(cfg.sync && cfg.sync.enabled)) lines.push('Warning: sync is off on this computer, so phone notes cannot reach it. Run: node install.js --vault <folder> --sync');
  console.log(lines.join('\n'));
  if (repo && (o['no-token'] || (process.stdin.isTTY && process.stdout.isTTY))) {
    console.log('');
    await phonelink.run({ vault: cfg.vault, noToken: !!o['no-token'], showLink: !!o['show-link'], device: o.device || '' });
  }
}

function findGh() {
  if (process.env.AGENT_VAULT_GH) return process.env.AGENT_VAULT_GH === 'none' ? null : process.env.AGENT_VAULT_GH;
  const names = process.platform === 'win32' ? ['gh.exe', 'gh'] : ['gh'];
  const extra = process.platform === 'win32'
    ? [path.join(HOME, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links'), 'C:\\Program Files\\GitHub CLI']
    : ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
  for (const d of (process.env.PATH || '').split(path.delimiter).filter(Boolean).concat(extra)) {
    for (const n of names) { const f = path.join(d, n); if (fs.existsSync(f)) return f; }
  }
  return null;
}

function askSync(question) {
  process.stdout.write(`${question} [y/N] `);
  const buf = Buffer.alloc(1);
  let line = '';
  for (;;) {
    let n = 0;
    try { n = fs.readSync(0, buf, 0, 1, null); } catch (e) { if (e.code === 'EAGAIN') continue; break; }
    if (!n) break;
    const c = buf.toString();
    if (c === '\n') break;
    line += c;
  }
  return /^y(es)?$/i.test(line.trim());
}

function consent(question, flag, say) {
  if (flag) { say(`${question} yes (allowed by flag)`); return true; }
  if (process.stdin.isTTY && process.stdout.isTTY) return askSync(question);
  say(`${question} not allowed: no terminal to ask in and no consent flag was given.`);
  return false;
}

function ensureGh(o, say, dry) {
  let gh = findGh();
  if (!gh) {
    if (dry) { say('GitHub CLI (gh) is missing: the installer would ask permission to install it.'); return null; }
    if (!consent('GitHub CLI (gh) is needed to create the private repository. Install it now?', o['yes-install-gh'], say)) {
      throw new Error('GitHub sync needs gh and installing it was not allowed. Ask the user, then rerun with --yes-install-gh, or install gh yourself (https://cli.github.com).');
    }
    if (process.platform === 'win32') {
      const r = spawnSync('winget', ['install', '--id', 'GitHub.cli', '-e', '--source', 'winget', '--scope', 'user', '--accept-package-agreements', '--accept-source-agreements'], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('winget could not install gh. Install it from https://cli.github.com and rerun.');
    } else if (process.platform === 'darwin' && spawnSync('brew', ['--version']).status === 0) {
      const r = spawnSync('brew', ['install', 'gh'], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('brew could not install gh. Install it from https://cli.github.com and rerun.');
    } else {
      throw new Error('Install gh with your package manager (https://github.com/cli/cli/blob/trunk/docs/install_linux.md) and rerun.');
    }
    gh = findGh();
    if (!gh) throw new Error('gh was installed but is not visible yet. Open a new terminal and rerun the same command.');
  }
  if (dry) { say(`gh found: ${gh}`); return gh; }
  if (spawnSync(gh, ['auth', 'status', '--hostname', 'github.com'], { encoding: 'utf8' }).status !== 0) {
    if (!consent('You are not logged in to GitHub. Log in now (a browser window opens)?', o['yes-login'], say)) {
      throw new Error('GitHub sync needs a GitHub login and it was not allowed. Ask the user, then rerun with --yes-login.');
    }
    if (!(process.stdin.isTTY && process.stdout.isTTY)) {
      throw new Error('LOGIN_REQUIRED: gh login is interactive. Ask the user to run this in their own terminal, then rerun the same command:\n  gh auth login --web --git-protocol https --hostname github.com');
    }
    const r = spawnSync(gh, ['auth', 'login', '--web', '--git-protocol', 'https', '--hostname', 'github.com'], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('GitHub login did not finish. Rerun the command to try again.');
  }
  spawnSync(gh, ['auth', 'setup-git', '--hostname', 'github.com'], { encoding: 'utf8' });
  return gh;
}

function joinVault(o, vault, say, dry) {
  const target = o['sync-join'];
  if (fs.existsSync(vault) && fs.readdirSync(vault).length) throw new Error(`${vault} is not empty. Joining needs a new or empty folder.`);
  const viaGh = /^[\w.-]+\/[\w.-]+$/.test(target) && !fs.existsSync(target);
  if (dry) { say(`Would clone ${target} into ${vault}.`); return; }
  let r;
  if (viaGh) {
    const gh = ensureGh(o, say, dry);
    r = spawnSync(gh, ['repo', 'clone', target, vault], { stdio: 'inherit' });
  } else {
    r = spawnSync('git', ['clone', target, vault], { stdio: 'inherit', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  }
  if (r.status !== 0) throw new Error(`Could not clone ${target}.`);
  say(`Cloned ${target} into ${vault}.`);
}

function setupSync(o, vault, engine, say, dry) {
  if (dry) { say('Would create or connect the private repository, move project paths to a machine-local file and push the vault.'); return; }
  let args;
  if (o['sync-join']) args = ['sync', 'enable'];
  else if (o['sync-url']) args = ['sync', 'init', '--url', o['sync-url']];
  else args = ['sync', 'init', '--repo', o['sync-repo'] || 'ai-vault'];
  const r = spawnSync(process.execPath, [path.join(engine, 'vault.js'), ...args], { stdio: 'inherit', env: { ...process.env, AGENT_VAULT_HOME: engine } });
  if (r.status !== 0) throw new Error('Sync setup failed (see above). The vault and engine are installed; fix the cause and rerun the same command.');
  console.log('Sync is on: the vault is pulled when a session starts and pushed in the background when it ends.');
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

function askPacks(say) {
  const packs = [...OFFICE_MANDATORY];
  const extra = [['product', 'Interface Design and Infrastructure'], ['marketing', 'Marketing, Creative and Advertising']];
  for (const [p, what] of extra) if (askSync(`Add the ${p} pack (${what})?`)) packs.push(p);
  say(`Office packs: ${packs.join(', ')}`);
  return packs;
}

function officeChoice(o, vault, say, dry) {
  if (o.office && o['no-office']) throw new Error('Use only one of --office and --no-office.');
  const exists = fs.existsSync(path.join(vault, 'office', 'director.md'));
  const asked = !!(o.office || o['office-packs']);
  let install = false;
  let packs = null;
  if (o['no-office']) say(exists ? 'Office add-on: --no-office given, the existing office/ folder is left as it is.' : 'Office add-on: not installed (--no-office).');
  else if (asked) install = true;
  else if (!exists) {
    if (process.stdin.isTTY && process.stdout.isTTY) {
      if (askSync('Install the optional office add-on (director, departments, task board; workers run on your Claude Code and Codex subscriptions)?')) { install = true; packs = askPacks(say); }
    } else say('Office add-on: not installed. It is optional: ask the user, then rerun with --office [--office-packs core,product,marketing,knowledge].');
  }
  if (install && !packs) {
    packs = o['office-packs'] ? String(o['office-packs']).split(',').map((s) => s.trim()).filter(Boolean) : [...OFFICE_MANDATORY];
    for (const p of packs) if (!OFFICE_PACKS.includes(p)) throw new Error(`Unknown office pack: ${p} (known: ${OFFICE_PACKS.join(', ')})`);
    const missing = OFFICE_MANDATORY.filter((p) => !packs.includes(p));
    if (missing.length) { say(`Office packs ${missing.join(', ')} are mandatory with the office and were added.`); packs = [...missing, ...packs]; }
  }
  return { install, packs: packs ? [...new Set(packs)] : [], on: install || exists };
}

function installOffice(vault, packs, version, say, dry) {
  const base = path.join(ROOT, 'office-template');
  const dest = path.join(vault, 'office');
  let created = 0;
  const copyMissing = (s, d) => {
    for (const e of fs.readdirSync(s, { withFileTypes: true })) {
      const sp = path.join(s, e.name);
      const dp = path.join(d, e.name);
      if (e.isDirectory()) copyMissing(sp, dp);
      else if (!fs.existsSync(dp)) { if (!dry) { fs.mkdirSync(path.dirname(dp), { recursive: true }); fs.copyFileSync(sp, dp); } created++; }
    }
  };
  copyMissing(path.join(base, 'office'), dest);
  copyMissing(path.join(base, 'playbooks'), path.join(vault, 'playbooks'));
  for (const p of packs) copyMissing(path.join(base, 'packs', p, 'departments'), path.join(dest, 'departments'));
  const routesFile = path.join(dest, 'routes.md');
  const cur = readText(routesFile) || '';
  const have = new Set(cur.split(/\r?\n/).filter((l) => l.trim().startsWith('|')).map((l) => (l.split('|')[1] || '').trim().toLowerCase()));
  const rows = [];
  for (const p of packs) {
    for (const l of (readText(path.join(base, 'packs', p, 'routes.md')) || '').split(/\r?\n/)) {
      const kind = (l.split('|')[1] || '').trim().toLowerCase();
      if (l.trim().startsWith('|') && kind && !have.has(kind)) { rows.push(l.trim()); have.add(kind); }
    }
  }
  if (rows.length && !dry) {
    const head = cur || readText(path.join(base, 'office', 'routes.md')) || '';
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(routesFile, head.replace(/\s*$/, '\n') + rows.join('\n') + '\n', 'utf8');
  }
  const packsFile = path.join(dest, 'packs.json');
  let known = [];
  try { known = JSON.parse(readText(packsFile) || '{}').packs || []; } catch { known = []; }
  const all = [...new Set([...known, ...packs])];
  if (!dry && JSON.stringify(all) !== JSON.stringify(known)) fs.writeFileSync(packsFile, JSON.stringify({ packs: all, version }, null, 2) + '\n', 'utf8');
  ensureOfficeTag(vault, dry);
  say(`Office add-on in ${dest}: packs ${all.join(', ')}; ${created} new file(s), ${rows.length} new route(s), existing files untouched.`);
}

function ensureOfficeTag(vault, dry) {
  const f = path.join(vault, '_system', 'tags.md');
  const cur = readText(f);
  if (cur === null || /^- office:/m.test(cur) || dry) return;
  const line = '- office: the agent office: routes, departments, task board | ru: офис';
  const lines = cur.split(/\r?\n/);
  const at = lines.findIndex((l) => /^## Areas/.test(l));
  if (at < 0) { fs.writeFileSync(f, cur.replace(/\s*$/, '\n') + line + '\n', 'utf8'); return; }
  let end = at + 1;
  while (end < lines.length && !/^## /.test(lines[end])) end++;
  while (end > at + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, line);
  fs.writeFileSync(f, lines.join('\n'), 'utf8');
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

function instructions(file, tplName, vault, engine, force, say, put, backup, officeOn) {
  const tpl = fs.readFileSync(path.join(ROOT, 'agents', tplName), 'utf8')
    .split('{{VAULT}}').join(vault).split('{{ENGINE}}').join(fwd(engine))
    .split(/\r?\n/).filter((l) => officeOn || l.trim() !== '{{OFFICE}}').join('\n')
    .split('{{OFFICE}}').join(OFFICE_LINE).trim();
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

if (require.main === module) {
  try { Promise.resolve(main()).catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); }); } catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }
} else module.exports = { parseSemver, compareSemver, fetchLatestRelease };
