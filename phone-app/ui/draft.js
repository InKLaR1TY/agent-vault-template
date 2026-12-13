export function emptyDraft() {
  return { text: '', tags: [], newTags: [], attachments: [] };
}

export function isEmpty(draft) {
  return !draft.text.trim() && !draft.attachments.length;
}

export function hasContent(draft) {
  return !isEmpty(draft) || draft.tags.length > 0 || draft.newTags.length > 0;
}

export function serializeDraft(draft, now = Date.now()) {
  return {
    v: 1,
    updated: now,
    text: String(draft.text || ''),
    tags: [...draft.tags],
    newTags: [...draft.newTags],
    attachments: draft.attachments.map((a) => ({ name: a.name, mime: a.mime || '', bytes: a.bytes })),
  };
}

export function deserializeDraft(raw) {
  const out = emptyDraft();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return out;
  if (typeof raw.text === 'string') out.text = raw.text;
  if (Array.isArray(raw.tags)) out.tags = raw.tags.filter((t) => typeof t === 'string');
  if (Array.isArray(raw.newTags)) out.newTags = raw.newTags.filter((t) => typeof t === 'string');
  if (Array.isArray(raw.attachments)) {
    for (const a of raw.attachments) {
      if (a && typeof a.name === 'string' && a.bytes instanceof Uint8Array) out.attachments.push({ name: a.name, mime: typeof a.mime === 'string' ? a.mime : '', bytes: a.bytes });
    }
  }
  return out;
}

export function addTag(draft, name) {
  if (!draft.tags.includes(name)) draft.tags.push(name);
}

export function addNewTag(draft, text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t && !draft.newTags.includes(t)) draft.newTags.push(t);
}

export function removeTag(draft, name) {
  draft.tags = draft.tags.filter((t) => t !== name);
}

export function removeNewTag(draft, text) {
  draft.newTags = draft.newTags.filter((t) => t !== text);
}

export function mergeDrafts(base, extra) {
  const out = { text: base.text, tags: [...base.tags], newTags: [...base.newTags], attachments: [...base.attachments] };
  if (extra.text && extra.text.trim()) out.text = out.text.trim() ? `${out.text.replace(/\s+$/, '')}\n\n${extra.text}` : extra.text;
  for (const t of extra.tags) if (!out.tags.includes(t)) out.tags.push(t);
  for (const t of extra.newTags) if (!out.newTags.includes(t)) out.newTags.push(t);
  out.attachments.push(...extra.attachments);
  return out;
}

export function pushRecent(recent, names, max = 12) {
  const out = [...names.slice().reverse(), ...recent];
  return [...new Set(out)].slice(0, max);
}
