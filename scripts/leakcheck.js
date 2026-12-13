#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TEXT_EXT = new Set(['.js', '.json', '.md', '.template', '.txt', '.yml', '.yaml', '.html', '.css', '.webmanifest', '.svg', '.gitignore', '.gitkeep', '']);
const ZERO = /^0+$/;

const GENERIC = [
  ['secret', /(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|y0_[A-Za-z0-9_-]{30,}|xox[bap]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ['credential assignment', /(password|passwd|token|secret|api[_-]?key)["']?\s*[:=]\s*["']?(?=[^\s"'<>{}$()]*\d)(?=[^\s"'<>{}$()]*[A-Za-z])[^\s"'<>{}$()]{8,}/i],
  ['e-mail address', /[A-Za-z0-9._%+-]+@(?!localhost\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['absolute Windows path', /\b[A-Za-z]:[\\/]{1,2}(?![\\/]?(?:Windows|Program Files|<))[A-Za-z0-9_.-]+/],
  ['user home path', /\/(?:Users|home)\/[A-Za-z0-9_.-]+\//],
  ['ip address', /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
];

const COMMIT_RULES = [
  ['AI Co-Authored-By trailer', /^\s*co-authored-by:.*(claude|anthropic|chatgpt|openai|codex)/im],
  ['"Generated with" footer', /^\W*generated with\b/im],
];

function privateTerms(root = ROOT) {
  const f = path.join(root, '.private-terms.txt');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
}

function scan(files, root = ROOT) {
  const terms = privateTerms(root).map((t) => t.toLowerCase());
  const problems = [];
  for (const f of files) {
    const rel = path.relative(root, f).split(path.sep).join('/');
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

function git(args, root) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function trackedFiles(root = ROOT) {
  const r = git(['ls-files', '-z'], root);
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr.trim()}`);
  return r.stdout.split('\0').filter(Boolean).map((p) => path.join(root, p)).filter((p) => fs.existsSync(p));
}

function newCommits(input, root = ROOT) {
  const shas = new Set();
  for (const line of input.split(/\r?\n/)) {
    const [, local, , remote] = line.trim().split(/\s+/);
    if (!local || ZERO.test(local)) continue;
    let r = null;
    if (remote && !ZERO.test(remote)) r = git(['rev-list', `${remote}..${local}`], root);
    if (!r || r.status !== 0) r = git(['rev-list', local, '--not', '--remotes'], root);
    if (r.status === 0) for (const s of r.stdout.split(/\s+/).filter(Boolean)) shas.add(s);
  }
  return [...shas];
}

function checkCommits(input, root = ROOT) {
  const problems = [];
  for (const sha of newCommits(input, root)) {
    const msg = git(['show', '-s', '--format=%B', sha], root).stdout;
    for (const [name, re] of COMMIT_RULES) if (re.test(msg)) problems.push(`commit ${sha.slice(0, 10)}: ${name}`);
  }
  return problems;
}

function readStdin() {
  if (process.stdin.isTTY) return '';
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

function fail(title, problems) {
  console.error(`${title}\n${problems.slice(0, 40).join('\n')}`);
  process.exit(1);
}

function main() {
  const files = trackedFiles();
  const { problems, termCount } = scan(files);
  if (termCount === 0) console.warn('Warning: .private-terms.txt not found or empty; only generic leak patterns were checked.');
  if (problems.length) fail('Leak check failed:', problems);
  let note = '';
  if (process.argv.includes('--push')) {
    const bad = checkCommits(readStdin());
    if (bad.length) fail('Push blocked, new commit messages must not carry AI attribution:', bad);
    note = ', commit messages ok';
  }
  console.log(`Leak check passed (${files.length} files, ${termCount} private terms${note}).`);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }
}

module.exports = { scan, privateTerms, trackedFiles, checkCommits, newCommits, GENERIC, TEXT_EXT, COMMIT_RULES };
