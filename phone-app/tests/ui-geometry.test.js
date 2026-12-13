import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, exportScale, needsResize, jpegName, formatSize, totalBytes, sizeState, isResizable } from '../ui/image-math.js';
import { pathData, strokesToSvg, strokeWidth, averagePressure, pushStroke, undo, redo, COLORS, WIDTHS } from '../ui/sketch-geom.js';
import { WARN_BYTES, MAX_BYTES } from '../lib/queue.js';

test('fitSize keeps small images and scales the long side to 2048', () => {
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600, scaled: false });
  assert.deepEqual(fitSize(2048, 2048), { width: 2048, height: 2048, scaled: false });
  assert.deepEqual(fitSize(4096, 3072), { width: 2048, height: 1536, scaled: true });
  assert.deepEqual(fitSize(3000, 6000), { width: 1024, height: 2048, scaled: true });
  assert.deepEqual(fitSize(10000, 1), { width: 2048, height: 1, scaled: true });
  assert.equal(fitSize(0, 10).scaled, false);
});

test('needsResize only for decodable photo types', () => {
  assert.equal(needsResize('image/jpeg', 4000, 3000), true);
  assert.equal(needsResize('image/jpeg', 1000, 800), false);
  assert.equal(needsResize('image/gif', 4000, 3000), false);
  assert.equal(needsResize('image/svg+xml', 4000, 3000), false);
  assert.equal(isResizable('application/pdf'), false);
});

test('exportScale never exceeds the max side', () => {
  assert.equal(exportScale(400, 800), 2);
  assert.equal(exportScale(1500, 1000), 2048 / 1500);
  assert.ok(1500 * exportScale(1500, 1000) <= 2048);
  assert.equal(exportScale(0, 0), 1);
});

test('names and sizes', () => {
  assert.equal(jpegName('IMG_0001.HEIC'), 'IMG_0001.jpg');
  assert.equal(jpegName('noext'), 'noext.jpg');
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(2048), '2.0 KB');
  assert.equal(formatSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(totalBytes([{ bytes: new Uint8Array(3) }, { size: 4 }]), 7);
});

test('sizeState uses the same limits as the queue', () => {
  assert.equal(sizeState(WARN_BYTES), 'ok');
  assert.equal(sizeState(WARN_BYTES + 1), 'warn');
  assert.equal(sizeState(MAX_BYTES), 'warn');
  assert.equal(sizeState(MAX_BYTES + 1), 'refuse');
});

test('pathData handles 0, 1, 2 and many points', () => {
  assert.equal(pathData([]), '');
  assert.equal(pathData([{ x: 1, y: 2 }]), 'M1 2l0 0');
  assert.equal(pathData([{ x: 1, y: 2 }, { x: 3, y: 4 }]), 'M1 2L3 4');
  const d = pathData([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }, { x: 30, y: 10 }]);
  assert.equal(d, 'M0 0Q10 0 15 5Q20 10 25 10L30 10');
});

test('stroke width follows pressure', () => {
  const s = { color: COLORS.ink, width: WIDTHS.medium, points: [{ x: 0, y: 0, p: 0.5 }, { x: 1, y: 1, p: 0.5 }] };
  assert.equal(strokeWidth(s), 4);
  assert.equal(strokeWidth({ ...s, points: s.points.map((p) => ({ ...p, p: 1 })) }), 6);
  assert.equal(averagePressure([{ p: 0 }]), 0.5);
});

test('strokesToSvg builds a valid vector document', () => {
  const strokes = [
    { color: COLORS.ink, width: 4, points: [{ x: 10, y: 10, p: 0.5 }, { x: 50, y: 40, p: 0.5 }] },
    { color: COLORS.red, width: 8, points: [{ x: 5, y: 5, p: 0.5 }] },
    { color: COLORS.blue, width: 2, points: [] },
  ];
  const svg = strokesToSvg(strokes, { width: 300.4, height: 200 });
  assert.match(svg, /^<\?xml/);
  assert.match(svg, /<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="300" height="200" viewBox="0 0 300 200">/);
  assert.match(svg, /<rect width="300" height="200" fill="#ffffff"\/>/);
  assert.equal((svg.match(/<path /g) || []).length, 2);
  assert.match(svg, /stroke="#c62828" stroke-width="8"/);
  assert.match(svg, /<\/svg>\n$/);
});

test('undo and redo history', () => {
  let h = { strokes: [], redo: [] };
  assert.equal(undo(h), h);
  h = pushStroke(h, { id: 1 });
  h = pushStroke(h, { id: 2 });
  h = undo(h);
  assert.deepEqual(h.strokes, [{ id: 1 }]);
  assert.deepEqual(h.redo, [{ id: 2 }]);
  h = redo(h);
  assert.equal(h.strokes.length, 2);
  h = undo(h);
  h = pushStroke(h, { id: 3 });
  assert.deepEqual(h.redo, []);
  assert.equal(redo(h), h);
});
