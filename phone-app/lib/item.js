import { stamp, isoWithOffset, randomId, sanitizeName, uniqueName } from './util.js';

export const TYPES = ['note', 'voice', 'sketch', 'photo', 'file', 'mixed'];
export const TAG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function scalar(value) {
  const s = String(value);
  return s === '' || /^\s|\s$|[,[\]{}:#"'\\\n\r]/.test(s) ? JSON.stringify(s) : s;
}

function list(values) {
  return `[${values.map(scalar).join(', ')}]`;
}

function isAudio(a) {
  return /^audio\//i.test(a.mime || '') || /\.(webm|m4a|ogg|mp3|wav|aac|opus)$/i.test(a.name);
}

function isImage(a) {
  return /^image\//i.test(a.mime || '') || /\.(png|jpe?g|gif|webp|svg|heic)$/i.test(a.name);
}

function isSketch(a) {
  return /^sketch\.(png|svg)$/i.test(a.name);
}

export function deriveType(text, attachments) {
  if (!attachments.length) return 'note';
  if (String(text).trim()) return 'mixed';
  if (attachments.every(isAudio)) return 'voice';
  if (attachments.every(isSketch)) return 'sketch';
  if (attachments.every(isImage)) return 'photo';
  return 'file';
}

export function normalizeNewTags(newTags) {
  const out = [];
  for (const raw of newTags) {
    const t = String(raw).replace(/\s+/g, ' ').trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

export function buildItem({ text = '', type, tags = [], newTags = [], device = 'phone', lang = 'ru', attachments = [], now = new Date(), random = Math.random } = {}) {
  for (const t of tags) {
    if (typeof t !== 'string' || !TAG_RE.test(t)) throw new Error(`invalid tag "${t}": use lowercase latin kebab-case or put free text into newTags`);
  }
  if (type !== undefined && !TYPES.includes(type)) throw new Error(`invalid type "${type}"`);
  const body = String(text);
  const used = new Set(['item.md']);
  const files = [];
  const named = [];
  for (const a of attachments) {
    if (!(a.bytes instanceof Uint8Array)) throw new Error('attachment bytes must be a Uint8Array');
    const name = uniqueName(sanitizeName(a.name), used);
    named.push({ name, mime: a.mime });
    files.push({ name, content: a.bytes });
  }
  const finalType = type ?? deriveType(body, named);
  const id = `${stamp(now)}-${randomId(random, 4)}`;
  const folder = `inbox/phone/${id}/`;
  const head = [
    '---',
    `id: ${id}`,
    `created: ${isoWithOffset(now)}`,
    `type: ${finalType}`,
    `tags: ${list([...new Set(tags)])}`,
    `new_tags: ${list(normalizeNewTags(newTags))}`,
    `device: ${scalar(device)}`,
    `lang: ${scalar(lang)}`,
    '---',
  ].join('\n') + '\n';
  const itemMd = head + (body.trim() ? '\n' + body.replace(/\s+$/, '') + '\n' : '');
  return {
    id,
    folder,
    files: [{ path: `${folder}item.md`, content: itemMd }, ...files.map((f) => ({ path: folder + f.name, content: f.content }))],
  };
}
