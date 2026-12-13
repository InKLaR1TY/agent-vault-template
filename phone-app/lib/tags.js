export const TAGS_PATH = '_system/phone-tags.json';
export const TAGS_CACHE_KEY = 'tags-cache';

function norm(s) {
  return String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

function shape(raw) {
  return {
    updated: raw && raw.updated ? raw.updated : null,
    tags: Array.isArray(raw && raw.tags) ? raw.tags : [],
    projects: Array.isArray(raw && raw.projects) ? raw.projects : [],
  };
}

export async function loadTags(client, store) {
  let error = null;
  try {
    const file = await client.getFile(TAGS_PATH);
    if (file) {
      const data = shape(JSON.parse(file.text));
      await store.put(TAGS_CACHE_KEY, data);
      return { ...data, fromCache: false };
    }
  } catch (e) {
    error = e;
  }
  const cached = await store.get(TAGS_CACHE_KEY);
  if (cached) return { ...shape(cached), fromCache: true, ...(error ? { error } : {}) };
  if (error) throw error;
  return { ...shape(null), fromCache: false };
}

function entries(data) {
  const out = [...(data.tags || [])];
  const have = new Set(out.map((t) => t.name));
  for (const p of data.projects || []) {
    if (!have.has(p.slug)) out.push({ name: p.slug, ru: p.ru || '', meaning: '', meaning_ru: '', group: 'project', uses: 0 });
  }
  return out;
}

function fieldScore(field, q) {
  const f = norm(field);
  if (!f) return 0;
  if (f === q) return 120;
  if (f.startsWith(q)) return 100;
  if (f.split(/[\s-]+/).some((w) => w.startsWith(q))) return 80;
  if (f.includes(q)) return 50;
  return 0;
}

export function searchTags(data, query, lang = 'en', recent = []) {
  const q = norm(query);
  const recentRank = new Map(recent.map((name, i) => [name, i]));
  const rows = [];
  for (const tag of entries(data)) {
    let score = 0;
    if (q) {
      score = Math.max(fieldScore(tag.name, q), fieldScore(tag.ru, q), fieldScore(tag.name, q.replace(/ /g, '-')));
      const meaning = Math.max(fieldScore(tag.meaning, q), fieldScore(tag.meaning_ru, q));
      if (!score && meaning) score = Math.min(meaning, 40) / 2;
      if (!score) continue;
      if (lang === 'ru' && fieldScore(tag.ru, q) === score) score += 1;
      if (lang !== 'ru' && fieldScore(tag.name, q) === score) score += 1;
    }
    rows.push({ tag, score, recent: recentRank.has(tag.name) ? recentRank.get(tag.name) : Infinity, uses: tag.uses || 0 });
  }
  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.recent !== b.recent) return a.recent - b.recent;
    if (b.uses !== a.uses) return b.uses - a.uses;
    return a.tag.name < b.tag.name ? -1 : a.tag.name > b.tag.name ? 1 : 0;
  });
  return rows.map((r) => r.tag);
}

export function displayName(tag, lang = 'en') {
  return lang === 'ru' && tag.ru ? tag.ru : tag.name;
}

export function resolveInput(data, text) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const q = norm(raw);
  const kebab = q.replace(/ /g, '-');
  const all = entries(data);
  for (const t of all) if (t.name === q || t.name === kebab) return { tag: t.name };
  for (const t of all) if (t.ru && norm(t.ru) === q) return { tag: t.name };
  return { newTag: raw };
}
