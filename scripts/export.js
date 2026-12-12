#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const INCLUDE = ['README.md', 'README.ru.md', 'INSTALL.md', 'VERSION', 'install.js', 'engine', 'agents', 'vault-template'];
const SKIP_NAMES = new Set(['.git', 'node_modules', 'dist', '.private-terms.txt']);
const TEXT_EXT = new Set(['.js', '.json', '.md', '.template', '.txt', '.gitignore', '.gitkeep', '']);

const GENERIC = [
  ['secret', /(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|y0_[A-Za-z0-9_-]{30,}|xox[bap]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ['credential assignment', /(password|passwd|token|secret|api[_-]?key)["']?\s*[:=]\s*["']?(?=[^\s"'<>{}$()]*\d)(?=[^\s"'<>{}$()]*[A-Za-z])[^\s"'<>{}$()]{8,}/i],
  ['e-mail address', /[A-Za-z0-9._%+-]+@(?!localhost\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['absolute Windows path', /\b[A-Za-z]:[\\/]{1,2}(?![\\/]?(?:Windows|<))[A-Za-z0-9_.-]+/],
  ['user home path', /\/(?:Users|home)\/[A-Za-z0-9_.-]+\//],
  ['ip address', /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
];

function listFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
}

function privateTerms() {
  const f = path.join(ROOT, '.private-terms.txt');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
}

function scan(files) {
  const terms = privateTerms().map((t) => t.toLowerCase());
  const problems = [];
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (!TEXT_EXT.has(path.extname(f).toLowerCase())) { problems.push(`${rel}: unexpected file type`); continue; }
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const [name, re] of GENERIC) if (re.test(line) && !/WINDIR|127\.0\.0\.1|0\.0\.0\.0/.test(line)) problems.push(`${rel}:${i + 1}: ${name}`);
      const low = line.toLowerCase();
      for (const t of terms) if (low.includes(t)) problems.push(`${rel}:${i + 1}: private term "${t}"`);
    });
  }
  return { problems, termCount: terms.length };
}

function main() {
  const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
  const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-vault-export-'));
  const name = `agent-vault-template-v${version}`;
  const stage = path.join(stageRoot, name);
  fs.mkdirSync(stage);
  const files = [];
  for (const item of INCLUDE) {
    const src = path.join(ROOT, item);
    if (!fs.existsSync(src)) throw new Error(`Missing ${item}`);
    const dst = path.join(stage, item);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { recursive: true, filter: (s) => !SKIP_NAMES.has(path.basename(s)) });
  }
  listFiles(stage, files);
  const { problems, termCount } = scan(files.map((f) => path.join(ROOT, path.relative(stage, f))));
  if (termCount === 0) console.warn('Warning: .private-terms.txt not found or empty; only generic leak patterns were checked.');
  if (problems.length) {
    console.error(`Leak check failed, nothing packed:\n${problems.slice(0, 40).join('\n')}`);
    fs.rmSync(stageRoot, { recursive: true, force: true });
    process.exit(1);
  }
  const dist = path.join(ROOT, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const zip = path.join(dist, `${name}.zip`);
  fs.rmSync(zip, { force: true });
  const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tarBin, ['-a', '-cf', zip, '-C', stageRoot, name], { encoding: 'utf8' });
  fs.rmSync(stageRoot, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`tar failed: ${r.stderr}`);
  console.log(`Leak check passed (${files.length} files, ${termCount} private terms). Built ${zip}`);
}

try { main(); } catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }
