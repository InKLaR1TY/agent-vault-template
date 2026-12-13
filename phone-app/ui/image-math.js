import { WARN_BYTES, MAX_BYTES } from '../lib/queue.js';

export const MAX_SIDE = 2048;
export const JPEG_QUALITY = 0.85;
const RESIZABLE = /^image\/(jpeg|png|webp|bmp)$/i;

export function fitSize(width, height, max = MAX_SIDE) {
  if (!(width > 0 && height > 0)) return { width: 0, height: 0, scaled: false };
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height, scaled: false };
  const k = max / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scaled: true };
}

export function exportScale(width, height, max = MAX_SIDE, want = 2) {
  const longest = Math.max(width, height);
  if (!(longest > 0)) return 1;
  return Math.min(want, max / longest);
}

export function isResizable(mime) {
  return RESIZABLE.test(mime || '');
}

export function needsResize(mime, width, height, max = MAX_SIDE) {
  return isResizable(mime) && fitSize(width, height, max).scaled;
}

export function jpegName(name) {
  const base = String(name || 'photo').replace(/\.[A-Za-z0-9]{1,8}$/, '');
  return (base || 'photo') + '.jpg';
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function totalBytes(attachments) {
  let n = 0;
  for (const a of attachments) n += a.bytes ? a.bytes.length : a.size || 0;
  return n;
}

export function sizeState(total) {
  if (total > MAX_BYTES) return 'refuse';
  if (total > WARN_BYTES) return 'warn';
  return 'ok';
}
