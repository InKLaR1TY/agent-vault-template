import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { memoryStore } from '../lib/queue.js';
import { loadTags, searchTags, displayName, resolveInput } from '../lib/tags.js';

const DATA = {
  updated: '2026-12-13T00:00:00Z',
  tags: [
    { name: 'school', ru: 'учёба', meaning: 'university coursework and projects', meaning_ru: 'учебные курсы', group: 'area', uses: 12 },
    { name: 'idea', ru: 'идея', meaning: 'something to think about', meaning_ru: 'над чем подумать', group: 'kind', uses: 30 },
    { name: 'buy', ru: 'купить', meaning: 'things to purchase', meaning_ru: 'покупки', group: 'kind', uses: 5 },
    { name: 'ideal-gas', ru: '', meaning: 'physics notes', meaning_ru: '', group: 'area', uses: 1 },
  ],
  projects: [{ slug: 'bike-app', ru: 'велоприложение' }],
};

test('loadTags reads the vault file and caches it', async () => {
  const t = await setup({ files: { '_system/phone-tags.json': JSON.stringify(DATA) } });
  try {
    const store = memoryStore();
    const data = await loadTags(t.client, store);
    assert.equal(data.fromCache, false);
    assert.equal(data.tags.length, 4);
    assert.equal(data.projects[0].slug, 'bike-app');
    assert.equal(data.updated, DATA.updated);
    assert.ok(await store.get('tags-cache'));
  } finally {
    await t.close();
  }
});

test('offline falls back to the cache; without a cache the error is thrown', async () => {
  const t = await setup({ files: { '_system/phone-tags.json': JSON.stringify(DATA) } });
  try {
    const store = memoryStore();
    await assert.rejects(
      (async () => {
        t.mock.fail({ drop: true, times: 1 });
        return loadTags(t.client, store);
      })(),
      (e) => e.kind === 'network'
    );
    await loadTags(t.client, store);
    t.mock.fail({ drop: true, times: 1 });
    const data = await loadTags(t.client, store);
    assert.equal(data.fromCache, true);
    assert.equal(data.tags.length, 4);
    assert.equal(data.error.kind, 'network');
  } finally {
    await t.close();
  }
});

test('missing tags file gives an empty set unless cached', async () => {
  const t = await setup();
  try {
    const data = await loadTags(t.client, memoryStore());
    assert.deepEqual({ tags: data.tags, projects: data.projects, fromCache: data.fromCache }, { tags: [], projects: [], fromCache: false });
  } finally {
    await t.close();
  }
});

test('searchTags matches names, ru names and meanings in both languages', () => {
  const names = (q, lang) => searchTags(DATA, q, lang).map((t) => t.name);
  assert.deepEqual(names('идея', 'ru'), ['idea']);
  assert.deepEqual(names('IDEA', 'en')[0], 'idea');
  assert.deepEqual(names('учеб', 'ru'), ['school']);
  assert.ok(names('coursework', 'en').includes('school'));
  assert.ok(names('покупки', 'ru').includes('buy'));
  assert.ok(names('вело', 'ru').includes('bike-app'));
  assert.deepEqual(names('zzz', 'en'), []);
});

test('searchTags ranks prefix first, then recent, then most used', () => {
  assert.deepEqual(searchTags(DATA, 'ide', 'en').map((t) => t.name), ['idea', 'ideal-gas']);
  const empty = searchTags(DATA, '', 'en').map((t) => t.name);
  assert.equal(empty[0], 'idea');
  assert.equal(empty[1], 'school');
  const recent = searchTags(DATA, '', 'en', ['buy']).map((t) => t.name);
  assert.equal(recent[0], 'buy');
  assert.equal(searchTags(DATA, 'school', 'en')[0].name, 'school');
  assert.equal(searchTags({ tags: [{ name: 'bb', uses: 1 }, { name: 'ba', uses: 9 }, { name: 'bc', uses: 1 }] }, 'b', 'en')[0].name, 'ba');
});

test('displayName follows the tag language', () => {
  assert.equal(displayName(DATA.tags[0], 'ru'), 'учёба');
  assert.equal(displayName(DATA.tags[0], 'en'), 'school');
  assert.equal(displayName(DATA.tags[3], 'ru'), 'ideal-gas');
});

test('resolveInput maps typed text to canonical tags or new tags', () => {
  assert.deepEqual(resolveInput(DATA, 'идея'), { tag: 'idea' });
  assert.deepEqual(resolveInput(DATA, 'Учеба'), { tag: 'school' });
  assert.deepEqual(resolveInput(DATA, ' Idea '), { tag: 'idea' });
  assert.deepEqual(resolveInput(DATA, 'ideal gas'), { tag: 'ideal-gas' });
  assert.deepEqual(resolveInput(DATA, 'велоприложение'), { tag: 'bike-app' });
  assert.deepEqual(resolveInput(DATA, '  новая   тема '), { newTag: 'новая тема' });
  assert.equal(resolveInput(DATA, '   '), null);
});
