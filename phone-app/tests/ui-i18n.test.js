import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS, translate } from '../ui/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sources() {
  const out = [path.join(ROOT, 'app.js')];
  for (const f of fs.readdirSync(path.join(ROOT, 'ui'))) if (f.endsWith('.js') && f !== 'i18n.js') out.push(path.join(ROOT, 'ui', f));
  return out;
}

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test('ru and en have identical key sets', () => {
  const en = Object.keys(STRINGS.en).sort();
  const ru = Object.keys(STRINGS.ru).sort();
  assert.deepEqual(ru, en);
});

test('placeholders match between languages and no value is empty', () => {
  for (const key of Object.keys(STRINGS.en)) {
    assert.ok(STRINGS.en[key].trim(), key);
    assert.ok(STRINGS.ru[key].trim(), key);
    assert.deepEqual(placeholders(STRINGS.ru[key]), placeholders(STRINGS.en[key]), key);
  }
});

test('every static t() key used by the code exists', () => {
  const used = new Set();
  for (const file of sources()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\bt\('([^']+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size > 50);
  const missing = [...used].filter((k) => !(k in STRINGS.en) && !k.endsWith('.'));
  assert.deepEqual(missing, []);
});

test('dynamic key families are complete', () => {
  const families = {
    'err.': ['auth', 'notfound', 'toolarge', 'conflict', 'server', 'ratelimit', 'network'],
    'status.': ['queued', 'sending', 'sent', 'error'],
    'nav.': ['capture', 'queue', 'settings'],
    'sketch.color.': ['ink', 'blue', 'red'],
    'sketch.width.': ['thin', 'medium', 'thick'],
    'check.': ['ok', 'badToken', 'noRepo', 'noBranch', 'noWrite', 'offline', 'ratelimit', 'server'],
    'voice.': ['unsupported', 'denied', 'nomic', 'busy', 'failed', 'empty'],
    'settings.tags': ['Fresh', 'Cached'],
  };
  for (const [prefix, names] of Object.entries(families)) for (const n of names) assert.ok(`${prefix}${n}` in STRINGS.en, prefix + n);
});

test('keys returned by checkResultKey and voice errorKey exist', async () => {
  const { checkResultKey } = await import('../ui/config.js');
  const { errorKey } = await import('../ui/voice.js');
  for (const kind of ['auth', 'notfound', 'network', 'ratelimit', 'server']) assert.ok(checkResultKey({ error: { kind } }) in STRINGS.en);
  assert.ok(checkResultKey({ result: { ok: false } }) in STRINGS.en);
  assert.ok(checkResultKey({ result: { ok: true, canWrite: false } }) in STRINGS.en);
  assert.ok(checkResultKey({ result: { ok: true, canWrite: true } }) in STRINGS.en);
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'Other']) assert.ok(errorKey({ name }) in STRINGS.en);
});

test('translate substitutes params and falls back to the key', () => {
  assert.equal(translate('en', 'status.sentN', { n: 3 }), 'Sent: 3.');
  assert.equal(translate('ru', 'status.sentN', { n: 3 }), 'Отправлено: 3.');
  assert.equal(translate('en', 'no.such.key'), 'no.such.key');
});

test('no emoji and no code comments in shipped files', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'icons' || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|html|css|webmanifest|md)$/.test(e.name)) files.push(p);
    }
  };
  walk(ROOT);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!emoji.test(text), `emoji in ${f}`);
    if (f.endsWith('.js') && !f.includes(`${path.sep}tests${path.sep}`)) {
      assert.ok(!/^\s*\/\/|\/\*/m.test(text.replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`|\/[^/\n ]+\/[gimsuy]*/g, '')), `comment in ${f}`);
    }
  }
});
