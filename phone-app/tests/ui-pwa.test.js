import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../version.js';
import { pickMime, voiceName, formatTime, errorKey, isSupported } from '../ui/voice.js';
import { createServer } from '../tools/serve.js';
import { build, encodePng } from '../tools/make-icons.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('version constant is semver', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(fs.readFileSync(path.join(ROOT, 'version.js'), 'utf8').trim(), `export const VERSION = '${VERSION}';`);
});

test('manifest is complete and relative', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  assert.ok(m.name && m.short_name && m.theme_color && m.background_color);
  const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose}`);
  assert.ok(sizes.includes('192x192:any') && sizes.includes('512x512:any') && sizes.includes('512x512:maskable'));
  for (const i of m.icons) assert.ok(!i.src.startsWith('/'));
  assert.equal(m.share_target.method, 'POST');
  assert.equal(m.share_target.enctype, 'multipart/form-data');
  assert.deepEqual(Object.keys(m.share_target.params).sort(), ['files', 'text', 'title', 'url']);
  assert.ok(!m.share_target.action.startsWith('/'));
});

test('service worker precache lists every shipped module and tolerates icons', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter((p) => p && !p.startsWith('?'));
  const shipped = [];
  for (const dir of ['lib', 'ui']) for (const f of fs.readdirSync(path.join(ROOT, dir))) if (f.endsWith('.js')) shipped.push(`${dir}/${f}`);
  for (const f of ['index.html', 'app.js', 'styles.css', 'manifest.webmanifest', 'version.js']) shipped.push(f);
  for (const f of shipped) assert.ok(listed.includes(f), `${f} missing in precache`);
  for (const p of listed) {
    if (p.startsWith('icons/') || p === 'share-target') continue;
    assert.ok(fs.existsSync(path.join(ROOT, p)), `${p} listed but missing`);
  }
  assert.match(sw, /allSettled/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.ok(!/api\.github\.com/.test(sw));
});

test('index.html references only relative assets', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(m[1].startsWith('./'), m[1]);
});

test('voice helpers', () => {
  const Rec = (supported) => ({ isTypeSupported: (m) => supported.includes(m) });
  assert.equal(pickMime(Rec(['audio/webm', 'audio/mp4'])), 'audio/webm');
  assert.equal(pickMime(Rec(['audio/webm;codecs=opus', 'audio/webm'])), 'audio/webm;codecs=opus');
  assert.equal(pickMime(Rec(['audio/mp4'])), 'audio/mp4');
  assert.equal(pickMime(Rec([])), '');
  assert.equal(pickMime(undefined), '');
  assert.equal(voiceName('audio/mp4'), 'voice.m4a');
  assert.equal(voiceName('audio/webm;codecs=opus'), 'voice.webm');
  assert.equal(formatTime(75.9), '01:15');
  assert.equal(formatTime(-3), '00:00');
  assert.equal(errorKey({ name: 'NotAllowedError' }), 'voice.denied');
  assert.equal(errorKey({ name: 'NotFoundError' }), 'voice.nomic');
  assert.equal(errorKey(null), 'voice.failed');
  assert.equal(isSupported({}, class {}), false);
  assert.equal(isSupported({ mediaDevices: { getUserMedia() {} } }, class {}), true);
  assert.equal(isSupported({ mediaDevices: { getUserMedia() {} } }, undefined), false);
});

test('icon generator writes valid PNG files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
  try {
    const files = build(dir);
    assert.equal(files.length, 3);
    for (const f of files) {
      const b = fs.readFileSync(f);
      assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    }
    const png = fs.readFileSync(path.join(dir, 'icon-192.png'));
    assert.equal(png.readUInt32BE(16), 192);
    assert.equal(encodePng(1, () => [0, 0, 0]).readUInt32BE(16), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^icons\/$/m);
});

test('static server sends correct MIME types and blocks traversal', async () => {
  const server = createServer(ROOT);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const get = (p) =>
    new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: p }, (res) => {
        res.resume();
        res.on('end', () => resolve(res));
      }).on('error', reject);
    });
  try {
    assert.match((await get('/app.js')).headers['content-type'], /^text\/javascript/);
    assert.match((await get('/manifest.webmanifest')).headers['content-type'], /^application\/manifest\+json/);
    assert.match((await get('/')).headers['content-type'], /^text\/html/);
    assert.equal((await get('/nope.js')).statusCode, 404);
    assert.notEqual((await get('/..%2f..%2fpackage.json')).statusCode, 200);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});
