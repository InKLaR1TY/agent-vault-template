import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDraft, isEmpty, hasContent, serializeDraft, deserializeDraft, addTag, addNewTag, removeTag, removeNewTag, mergeDrafts, pushRecent } from '../ui/draft.js';
import { sharedToDraft, sharedText, paramsToShared } from '../ui/share.js';
import { normalizeSettings, isConfigured, isValidRepo, effectiveBase, checkResultKey, detectLang, API_DEFAULT } from '../ui/config.js';
import { buildItem } from '../lib/item.js';

test('draft round trip keeps text, tags and bytes', () => {
  const d = emptyDraft();
  d.text = 'hello';
  addTag(d, 'school');
  addTag(d, 'school');
  addNewTag(d, '  new   tag ');
  d.attachments.push({ name: 'a.bin', mime: 'application/octet-stream', bytes: new Uint8Array([1, 2, 3]) });
  const back = deserializeDraft(structuredClone(serializeDraft(d, 5)));
  assert.equal(back.text, 'hello');
  assert.deepEqual(back.tags, ['school']);
  assert.deepEqual(back.newTags, ['new tag']);
  assert.deepEqual([...back.attachments[0].bytes], [1, 2, 3]);
  assert.equal(serializeDraft(d, 5).updated, 5);
});

test('deserializeDraft tolerates garbage', () => {
  for (const raw of [undefined, null, 5, 'x', {}, { v: 2 }]) assert.deepEqual(deserializeDraft(raw), emptyDraft());
  const d = deserializeDraft({ v: 1, text: 7, tags: ['a', 3], newTags: 'x', attachments: [{ name: 'n', bytes: 'no' }, null] });
  assert.equal(d.text, '');
  assert.deepEqual(d.tags, ['a']);
  assert.deepEqual(d.attachments, []);
});

test('emptiness rules', () => {
  const d = emptyDraft();
  assert.equal(isEmpty(d), true);
  d.text = '   \n';
  assert.equal(isEmpty(d), true);
  addTag(d, 'x');
  assert.equal(isEmpty(d), true);
  assert.equal(hasContent(d), true);
  d.attachments.push({ name: 'f', bytes: new Uint8Array(1) });
  assert.equal(isEmpty(d), false);
});

test('tag helpers and recent list', () => {
  const d = emptyDraft();
  addTag(d, 'a');
  addNewTag(d, 'zzz');
  removeTag(d, 'a');
  removeNewTag(d, 'zzz');
  assert.deepEqual([d.tags, d.newTags], [[], []]);
  assert.deepEqual(pushRecent(['a', 'b'], ['b', 'c']), ['c', 'b', 'a']);
  assert.equal(pushRecent([], Array.from({ length: 30 }, (_, i) => 't' + i)).length, 12);
});

test('shared data becomes a draft', () => {
  assert.equal(sharedText({ title: 'T', text: 'body', url: 'https://example.org/x' }), 'T\nbody\nhttps://example.org/x');
  assert.equal(sharedText({ title: 'same', text: 'same', url: '' }), 'same');
  assert.equal(sharedText({ title: '', text: 'see https://example.org/x', url: 'https://example.org/x' }), 'see https://example.org/x');
  assert.equal(sharedText({}), '');
  const d = sharedToDraft({ title: 'T', text: '', url: '', files: [{ name: 'p.jpg', mime: 'image/jpeg', bytes: new Uint8Array([9]) }, { name: 'bad', bytes: 'x' }] });
  assert.equal(d.text, 'T');
  assert.equal(d.attachments.length, 1);
  assert.deepEqual(sharedToDraft(null), emptyDraft());
});

test('GET share fallback params', () => {
  assert.deepEqual(paramsToShared('?title=A&text=B&url=C'), { title: 'A', text: 'B', url: 'C', files: [] });
  assert.equal(paramsToShared('?shared=1'), null);
  assert.equal(paramsToShared(''), null);
});

test('merging a shared draft keeps existing input', () => {
  const base = emptyDraft();
  base.text = 'mine';
  addTag(base, 'a');
  const extra = sharedToDraft({ text: 'shared', files: [{ name: 'f.txt', mime: 'text/plain', bytes: new Uint8Array(2) }] });
  const m = mergeDrafts(base, extra);
  assert.equal(m.text, 'mine\n\nshared');
  assert.deepEqual(m.tags, ['a']);
  assert.equal(m.attachments.length, 1);
  assert.equal(mergeDrafts(emptyDraft(), extra).text, 'shared');
});

test('a restored draft builds a valid item', () => {
  const d = deserializeDraft(serializeDraft({ text: 'note', tags: ['school'], newTags: ['bike'], attachments: [{ name: 'sketch.png', mime: 'image/png', bytes: new Uint8Array([1]) }, { name: 'sketch.svg', mime: 'image/svg+xml', bytes: new Uint8Array([2]) }] }));
  const item = buildItem({ text: d.text, tags: d.tags, newTags: d.newTags, attachments: d.attachments });
  assert.match(item.files[0].content, /type: mixed/);
  assert.equal(item.files.length, 3);
});

test('settings normalization and validation', () => {
  assert.equal(normalizeSettings(null, 'ru-RU').uiLang, 'ru');
  assert.equal(normalizeSettings(undefined, 'en-US').tagLang, 'en');
  assert.equal(detectLang('de'), 'en');
  const s = normalizeSettings({ repo: ' a/b ', branch: '', theme: 'neon', uiLang: 'xx', voiceDraft: 'yes', token: 'abc' }, 'en');
  assert.equal(s.repo, 'a/b');
  assert.equal(s.branch, 'main');
  assert.equal(s.theme, 'system');
  assert.equal(s.voiceDraft, false);
  assert.equal(isConfigured(s), true);
  assert.equal(isConfigured({ ...s, token: '' }), false);
  assert.equal(isValidRepo('only-name'), false);
  assert.equal(isValidRepo('o/n'), true);
});

test('api base override works only on local hosts', () => {
  const s = { apiBase: 'http://127.0.0.1:8787' };
  assert.equal(effectiveBase(s, '127.0.0.1'), 'http://127.0.0.1:8787');
  assert.equal(effectiveBase(s, 'localhost'), 'http://127.0.0.1:8787');
  assert.equal(effectiveBase(s, 'user.github.io'), API_DEFAULT);
  assert.equal(effectiveBase({ apiBase: '' }, 'localhost'), API_DEFAULT);
});

test('connection check outcomes map to messages', () => {
  assert.equal(checkResultKey({ error: { kind: 'auth' } }), 'check.badToken');
  assert.equal(checkResultKey({ error: { kind: 'notfound' } }), 'check.noRepo');
  assert.equal(checkResultKey({ error: { kind: 'network' } }), 'check.offline');
  assert.equal(checkResultKey({ result: { ok: true, canWrite: false } }), 'check.noWrite');
  assert.equal(checkResultKey({ result: { ok: false, canWrite: true } }), 'check.noBranch');
  assert.equal(checkResultKey({ result: { ok: true, canWrite: true } }), 'check.ok');
});
