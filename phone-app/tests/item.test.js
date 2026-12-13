import test from 'node:test';
import assert from 'node:assert/strict';
import { buildItem } from '../lib/item.js';
import { sanitizeName, base64Encode, base64Decode } from '../lib/util.js';

const NOW = new Date(2026, 11, 13, 9, 15, 0);
const rnd = () => 0.5;

function fm(item) {
  return item.files[0].content.split('\n---\n')[0].split('\n');
}

test('note item has the exact frontmatter and folder', () => {
  const item = buildItem({ text: 'buy milk', tags: ['idea', 'school'], newTags: ['  bike   repair '], now: NOW, random: rnd });
  assert.equal(item.id, '20261213-091500-iiii');
  assert.equal(item.folder, 'inbox/phone/20261213-091500-iiii/');
  assert.equal(item.files.length, 1);
  assert.equal(item.files[0].path, 'inbox/phone/20261213-091500-iiii/item.md');
  const lines = fm(item);
  assert.deepEqual(lines.slice(0, 1), ['---']);
  assert.deepEqual(
    lines.slice(1).map((l) => l.split(':')[0]),
    ['id', 'created', 'type', 'tags', 'new_tags', 'device', 'lang']
  );
  assert.ok(lines.includes('type: note'));
  assert.ok(lines.includes('tags: [idea, school]'));
  assert.ok(lines.includes('new_tags: [bike repair]'));
  assert.ok(lines.includes('device: phone'));
  assert.ok(lines.includes('lang: ru'));
  assert.ok(item.files[0].content.endsWith('---\n\nbuy milk\n'));
});

test('created is ISO with the local offset and round-trips', () => {
  const item = buildItem({ text: 'x', now: NOW });
  const created = item.files[0].content.match(/^created: (.+)$/m)[1];
  assert.match(created, /^2026-12-13T09:15:00[+-][0-9]{2}:[0-9]{2}$/);
  assert.equal(Date.parse(created), NOW.getTime());
});

test('rand4 is lowercase base36', () => {
  const item = buildItem({ text: 'x', now: NOW });
  assert.match(item.id, /^20261213-091500-[0-9a-z]{4}$/);
});

test('type derivation', () => {
  const att = (name, mime) => ({ name, mime, bytes: new Uint8Array([1, 2]) });
  const type = (o) => buildItem({ now: NOW, ...o }).files[0].content.match(/^type: (.+)$/m)[1];
  assert.equal(type({ text: 'a' }), 'note');
  assert.equal(type({ attachments: [att('voice.webm', 'audio/webm')] }), 'voice');
  assert.equal(type({ attachments: [att('sketch.png', 'image/png'), att('sketch.svg', 'image/svg+xml')] }), 'sketch');
  assert.equal(type({ attachments: [att('photo-1.jpg', 'image/jpeg')] }), 'photo');
  assert.equal(type({ attachments: [att('a.pdf', 'application/pdf')] }), 'file');
  assert.equal(type({ attachments: [att('photo-1.jpg', 'image/jpeg'), att('a.pdf', 'application/pdf')] }), 'file');
  assert.equal(type({ text: 'hi', attachments: [att('voice.webm', 'audio/webm')] }), 'mixed');
  assert.equal(type({ text: 'hi', type: 'note', attachments: [att('a.pdf', 'application/pdf')] }), 'note');
});

test('attachments are sanitized and deduplicated', () => {
  const bytes = new Uint8Array([9]);
  const item = buildItem({
    text: 'x',
    now: NOW,
    random: rnd,
    attachments: [
      { name: '../../etc/passwd', bytes, mime: 'text/plain' },
      { name: 'a.pdf', bytes, mime: 'application/pdf' },
      { name: 'a.pdf', bytes, mime: 'application/pdf' },
      { name: 'a.pdf', bytes, mime: 'application/pdf' },
      { name: '.hidden', bytes, mime: 'text/plain' },
      { name: 'item.md', bytes, mime: 'text/plain' },
    ],
  });
  const names = item.files.slice(1).map((f) => f.path.slice(item.folder.length));
  assert.deepEqual(names, ['_.._etc_passwd', 'a.pdf', 'a-2.pdf', 'a-3.pdf', 'hidden', 'item-2.md']);
  for (const n of names) assert.ok(!/[\\/]/.test(n) && !n.startsWith('.'));
});

test('sanitizeName rules', () => {
  assert.equal(sanitizeName('a/b\\c.txt'), 'a_b_c.txt');
  assert.equal(sanitizeName('x\u0000\u0007y.png'), 'xy.png');
  assert.equal(sanitizeName('...secret'), 'secret');
  assert.equal(sanitizeName(''), 'file');
  const long = sanitizeName('n'.repeat(200) + '.jpeg');
  assert.equal(long.length, 80);
  assert.ok(long.endsWith('.jpeg'));
});

test('tags must be canonical, free text goes to new_tags', () => {
  for (const bad of ['Idea', 'учёба', 'two words', 'a_b', '-a', 'a-', 'a--b', '']) {
    assert.throws(() => buildItem({ text: 'x', tags: [bad], now: NOW }), /invalid tag/);
  }
  const item = buildItem({ text: 'x', tags: ['a1', 'b-c-2'], newTags: ['Учёба', '', '  ', 'Учёба', 'a, b'], now: NOW });
  const content = item.files[0].content;
  assert.match(content, /^tags: \[a1, b-c-2\]$/m);
  assert.match(content, /^new_tags: \[Учёба, "a, b"\]$/m);
});

test('invalid type is rejected, non-bytes attachment is rejected', () => {
  assert.throws(() => buildItem({ text: 'x', type: 'bogus', now: NOW }), /invalid type/);
  assert.throws(() => buildItem({ attachments: [{ name: 'a', bytes: 'str', mime: 'x' }], now: NOW }), /Uint8Array/);
});

test('base64 helpers match Buffer', () => {
  for (const len of [0, 1, 2, 3, 4, 255, 1000]) {
    const bytes = new Uint8Array(len).map((_, i) => (i * 37 + 11) & 255);
    const enc = base64Encode(bytes);
    assert.equal(enc, Buffer.from(bytes).toString('base64'));
    assert.deepEqual(Buffer.from(base64Decode(enc)), Buffer.from(bytes));
  }
});
