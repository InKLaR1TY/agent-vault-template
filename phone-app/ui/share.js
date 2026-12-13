import { emptyDraft } from './draft.js';

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function sharedText({ title, text, url }) {
  const parts = [];
  const t = clean(title);
  const body = clean(text);
  const link = clean(url);
  if (t && t !== body) parts.push(t);
  if (body) parts.push(body);
  if (link && !body.includes(link)) parts.push(link);
  return parts.join('\n');
}

export function sharedToDraft(shared) {
  const draft = emptyDraft();
  if (!shared) return draft;
  draft.text = sharedText(shared);
  for (const f of shared.files || []) {
    if (f && f.bytes instanceof Uint8Array && f.name) draft.attachments.push({ name: f.name, mime: f.mime || '', bytes: f.bytes });
  }
  return draft;
}

export function paramsToShared(search) {
  const p = new URLSearchParams(search || '');
  const shared = { title: p.get('title') || '', text: p.get('text') || '', url: p.get('url') || '', files: [] };
  return shared.title || shared.text || shared.url ? shared : null;
}
