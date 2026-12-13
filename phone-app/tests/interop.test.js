import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildItem } from '../lib/item.js';
import { setup } from './helpers.js';

function parseValue(v) {
  v = v.trim();
  if (v.startsWith('[')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    const out = [];
    let i = 0;
    while (i < inner.length) {
      while (inner[i] === ' ') i++;
      if (inner[i] === '"') {
        let j = i + 1;
        while (inner[j] !== '"' || inner[j - 1] === '\\') j++;
        out.push(JSON.parse(inner.slice(i, j + 1)));
        i = j + 1;
      } else {
        let j = i;
        while (j < inner.length && inner[j] !== ',') j++;
        out.push(inner.slice(i, j).trim());
        i = j;
      }
      while (inner[i] === ',' || inner[i] === ' ') i++;
    }
    return out;
  }
  if (v.startsWith('"')) return JSON.parse(v);
  return v;
}

function parseItem(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
  assert.ok(m, 'frontmatter present');
  const meta = {};
  for (const line of m[1].split('\n')) {
    const k = line.indexOf(':');
    meta[line.slice(0, k)] = parseValue(line.slice(k + 1));
  }
  return { meta, body: m[2].trim() };
}

test('item files written to a fake vault parse back and match the inputs', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-vault-'));
  try {
    const item = buildItem({
      text: 'line one\n\nline two: with colon',
      tags: ['school', 'idea'],
      newTags: ['новая тема', 'a, b', 'say "hi"'],
      device: 'pixel',
      lang: 'en',
      now: new Date(2026, 11, 13, 9, 15, 0),
      random: () => 0.25,
      attachments: [{ name: 'voice.webm', bytes: new Uint8Array([1, 2, 3, 250]), mime: 'audio/webm' }],
    });
    for (const f of item.files) {
      const target = path.join(vault, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.content);
    }
    const pending = fs.readdirSync(path.join(vault, 'inbox', 'phone'));
    assert.deepEqual(pending, [item.id]);
    const dir = path.join(vault, 'inbox', 'phone', item.id);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['item.md', 'voice.webm']);
    const { meta, body } = parseItem(fs.readFileSync(path.join(dir, 'item.md'), 'utf8'));
    assert.equal(meta.id, item.id);
    assert.equal(meta.type, 'mixed');
    assert.deepEqual(meta.tags, ['school', 'idea']);
    assert.deepEqual(meta.new_tags, ['новая тема', 'a, b', 'say "hi"']);
    assert.equal(meta.device, 'pixel');
    assert.equal(meta.lang, 'en');
    assert.equal(Date.parse(meta.created), new Date(2026, 11, 13, 9, 15, 0).getTime());
    assert.equal(body, 'line one\n\nline two: with colon');
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'voice.webm'))], [1, 2, 3, 250]);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test('an item pushed through the client lands byte-exact in the mock repo', async () => {
  const t = await setup();
  try {
    const item = buildItem({ text: 'pushed', attachments: [{ name: 'photo-1.jpg', bytes: new Uint8Array([255, 216, 0, 1]), mime: 'image/jpeg' }], now: new Date(2026, 11, 13, 10, 0, 0) });
    await t.client.commitFiles({ message: `inbox: ${item.id}`, files: item.files });
    const s = t.mock.inspect();
    assert.deepEqual(s.paths, item.files.map((f) => f.path).sort());
    assert.equal(parseItem(s.text(`${item.folder}item.md`)).body, 'pushed');
    assert.deepEqual([...s.files[`${item.folder}photo-1.jpg`]], [255, 216, 0, 1]);
  } finally {
    await t.close();
  }
});
