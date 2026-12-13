import { h } from './dom.js';
import { COLORS, WIDTHS, strokesToSvg, pathData, strokeWidth, pushStroke, undo, redo } from './sketch-geom.js';
import { exportScale, MAX_SIDE } from './image-math.js';
import { utf8Encode } from '../lib/util.js';

function drawStrokes(ctx, strokes) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (!s.points.length) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = strokeWidth(s);
    ctx.stroke(new Path2D(pathData(s.points)));
  }
}

export function openSketch(t) {
  return new Promise((resolve) => {
    let history = { strokes: [], redo: [] };
    let color = 'ink';
    let width = 'medium';
    let current = null;
    let activeId = null;
    let frame = 0;
    const previous = document.activeElement;
    const canvas = h('canvas', { class: 'sketch-canvas', 'aria-label': t('sketch.canvas'), role: 'img' });
    const stage = h('div', { class: 'sketch-stage' }, canvas);
    const dlg = h('dialog', { class: 'full', 'aria-label': t('sketch.title') });
    const undoBtn = h('button', { type: 'button', onclick: () => change(undo) }, t('sketch.undo'));
    const redoBtn = h('button', { type: 'button', onclick: () => change(redo) }, t('sketch.redo'));
    const clearBtn = h('button', { type: 'button', onclick: () => {
      if (history.strokes.length) {
        history = { strokes: [], redo: [...history.redo, ...history.strokes.slice().reverse()].slice(-50) };
        sync();
      }
    } }, t('sketch.clear'));
    const doneBtn = h('button', { type: 'button', class: 'primary', onclick: () => finish(true) }, t('sketch.done'));
    const cancelBtn = h('button', { type: 'button', onclick: () => finish(false) }, t('sketch.cancel'));
    const colorBtns = Object.keys(COLORS).map((k) => h('button', { type: 'button', class: 'choice', 'data-color': k, 'aria-pressed': k === color ? 'true' : 'false', onclick: () => { color = k; mark(); } }, h('span', { class: 'swatch', style: `background:${COLORS[k]}` }), t('sketch.color.' + k)));
    const widthBtns = Object.keys(WIDTHS).map((k) => h('button', { type: 'button', class: 'choice', 'data-width': k, 'aria-pressed': k === width ? 'true' : 'false', onclick: () => { width = k; mark(); } }, t('sketch.width.' + k)));
    dlg.append(
      h('div', { class: 'toolbar' }, cancelBtn, undoBtn, redoBtn, clearBtn, doneBtn),
      h('div', { class: 'toolbar' }, colorBtns, widthBtns),
      stage,
    );
    function mark() {
      colorBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.color === color)));
      widthBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.width === width)));
    }
    function sync() {
      undoBtn.disabled = !history.strokes.length;
      redoBtn.disabled = !history.redo.length;
      clearBtn.disabled = !history.strokes.length;
      render();
    }
    function change(fn) {
      history = fn(history);
      sync();
    }
    function fit() {
      const rect = stage.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const hh = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.width = w + 'px';
      canvas.style.height = hh + 'px';
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
      render();
    }
    function render() {
      frame = 0;
      const ctx = canvas.getContext('2d');
      const k = canvas.width / (parseFloat(canvas.style.width) || canvas.width);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      drawStrokes(ctx, current ? [...history.strokes, current] : history.strokes);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    function point(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top, p: e.pointerType === 'mouse' ? 0.5 : e.pressure || 0.5 };
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (activeId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      activeId = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      current = { color: COLORS[color], width: WIDTHS[width], points: [point(e)] };
      schedule();
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId || !current) return;
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of events.length ? events : [e]) current.points.push(point(ev));
      schedule();
    });
    const end = (e) => {
      if (e.pointerId !== activeId) return;
      activeId = null;
      if (current) {
        history = pushStroke(history, current);
        current = null;
        sync();
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', fit);
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    async function exportPng(w, hh) {
      const scale = exportScale(w, hh, MAX_SIDE);
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(w * scale));
      out.height = Math.max(1, Math.round(hh * scale));
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawStrokes(ctx, history.strokes);
      const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
      return new Uint8Array(await blob.arrayBuffer());
    }
    async function finish(ok) {
      window.removeEventListener('resize', fit);
      const strokes = history.strokes;
      const w = parseFloat(canvas.style.width) || canvas.width;
      const hh = parseFloat(canvas.style.height) || canvas.height;
      let result = null;
      if (ok && strokes.length) {
        const png = await exportPng(w, hh);
        const svg = utf8Encode(strokesToSvg(strokes, { width: w, height: hh }));
        result = [
          { name: 'sketch.png', mime: 'image/png', bytes: png },
          { name: 'sketch.svg', mime: 'image/svg+xml', bytes: svg },
        ];
      }
      dlg.close();
      dlg.remove();
      if (previous && previous.focus) previous.focus();
      resolve(result);
    }
    document.body.append(dlg);
    dlg.showModal();
    fit();
    sync();
    doneBtn.focus();
  });
}
