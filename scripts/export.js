#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { scan } = require('./leakcheck');

const ROOT = path.resolve(__dirname, '..');
const INCLUDE = ['README.md', 'README.ru.md', 'INSTALL.md', 'VERSION', 'install.js', 'engine', 'agents', 'vault-template', 'phone-app', 'office-template'];
const SKIP_NAMES = new Set(['.git', 'node_modules', 'dist', 'icons', '.private-terms.txt']);

function listFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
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
