export const COLORS = { ink: '#111111', blue: '#1a4fd0', red: '#c62828' };
export const WIDTHS = { thin: 2, medium: 4, thick: 8 };

const r1 = (n) => Math.round(n * 10) / 10;

export function averagePressure(points) {
  if (!points.length) return 0.5;
  let sum = 0;
  for (const p of points) sum += p.p > 0 ? p.p : 0.5;
  return sum / points.length;
}

export function strokeWidth(stroke) {
  return r1(stroke.width * (0.5 + averagePressure(stroke.points)));
}

export function pathData(points) {
  const n = points.length;
  if (!n) return '';
  const a = points[0];
  if (n === 1) return `M${r1(a.x)} ${r1(a.y)}l0 0`;
  if (n === 2) return `M${r1(a.x)} ${r1(a.y)}L${r1(points[1].x)} ${r1(points[1].y)}`;
  let d = `M${r1(a.x)} ${r1(a.y)}`;
  for (let i = 1; i < n - 1; i++) {
    const p = points[i];
    const q = points[i + 1];
    d += `Q${r1(p.x)} ${r1(p.y)} ${r1((p.x + q.x) / 2)} ${r1((p.y + q.y) / 2)}`;
  }
  const last = points[n - 1];
  return d + `L${r1(last.x)} ${r1(last.y)}`;
}

export function strokesToSvg(strokes, { width, height, background = '#ffffff' }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const paths = strokes
    .filter((s) => s.points.length)
    .map((s) => `<path d="${pathData(s.points)}" fill="none" stroke="${s.color}" stroke-width="${strokeWidth(s)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" fill="${background}"/>`,
    ...paths,
    '</svg>',
    '',
  ].join('\n');
}

export function pushStroke(history, stroke) {
  return { strokes: [...history.strokes, stroke], redo: [] };
}

export function undo(history) {
  if (!history.strokes.length) return history;
  return { strokes: history.strokes.slice(0, -1), redo: [...history.redo, history.strokes[history.strokes.length - 1]] };
}

export function redo(history) {
  if (!history.redo.length) return history;
  return { strokes: [...history.strokes, history.redo[history.redo.length - 1]], redo: history.redo.slice(0, -1) };
}
