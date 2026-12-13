'use strict';

const EC_L = {
  1: [26, 7, [[1, 19]]],
  2: [44, 10, [[1, 34]]],
  3: [70, 15, [[1, 55]]],
  4: [100, 20, [[1, 80]]],
  5: [134, 26, [[1, 108]]],
  6: [172, 18, [[2, 68]]],
  7: [196, 20, [[2, 78]]],
  8: [242, 24, [[2, 97]]],
  9: [292, 30, [[2, 116]]],
  10: [346, 18, [[2, 68], [2, 69]]],
  11: [404, 20, [[4, 81]]],
  12: [466, 24, [[2, 92], [2, 93]]],
};

const ALIGN = {
  2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38],
  8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50], 11: [6, 30, 54], 12: [6, 32, 58],
};

const EXP = new Array(512);
const LOG = new Array(256);
(function initField() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gmul(a, b) {
  return a && b ? EXP[LOG[a] + LOG[b]] : 0;
}

function generator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gmul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function remainder(data, degree) {
  const gen = generator(degree);
  const res = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ res.shift();
    res.push(0);
    for (let i = 0; i < degree; i++) res[i] ^= gmul(gen[i + 1], factor);
  }
  return res;
}

function pickVersion(len) {
  for (let v = 1; v <= 12; v++) {
    const [total, ec, groups] = EC_L[v];
    const blocks = groups.reduce((n, g) => n + g[0], 0);
    const capacity = total - ec * blocks;
    if (4 + (v < 10 ? 8 : 16) + len * 8 <= capacity * 8) return v;
  }
  throw new Error('Text is too long for the QR code.');
}

function dataCodewords(bytes, version) {
  const [total, ec, groups] = EC_L[version];
  const blocks = groups.reduce((n, g) => n + g[0], 0);
  const capacity = total - ec * blocks;
  const bits = [];
  const push = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; words.length < capacity; pad ^= 0xec ^ 0x11) words.push(pad);
  const parts = [];
  let at = 0;
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const block = words.slice(at, at + size);
      at += size;
      parts.push({ data: block, ecc: remainder(block, ec) });
    }
  }
  const out = [];
  const longest = Math.max(...parts.map((p) => p.data.length));
  for (let i = 0; i < longest; i++) for (const p of parts) if (i < p.data.length) out.push(p.data[i]);
  for (let i = 0; i < ec; i++) for (const p of parts) out.push(p.ecc[i]);
  return out;
}

function bch(value, poly, bitsCount) {
  let v = value << bitsCount;
  const top = (n) => 31 - Math.clz32(n);
  while (v && top(v) >= top(poly)) v ^= poly << (top(v) - top(poly));
  return v;
}

function makeGrid(version) {
  const size = 17 + version * 4;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, dark) => { modules[r][c] = dark; fixed[r][c] = true; };
  const finder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        set(r, c, ring !== 2 && ring !== 4);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const pos = ALIGN[version] || [];
  for (const r of pos) {
    for (const c of pos) {
      if ((r === 6 && c === 6) || (r === 6 && c === pos[pos.length - 1]) || (r === pos[pos.length - 1] && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  for (let i = 0; i < 9; i++) {
    fixed[8][i] = true;
    fixed[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][size - 1 - i] = true;
    fixed[size - 1 - i][8] = true;
  }
  set(size - 8, 8, true);
  if (version >= 7) {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
      fixed[i][size - 11 + j] = true;
      fixed[size - 11 + j][i] = true;
    }
  }
  return { size, modules, fixed };
}

function placeData(grid, codewords) {
  const { size, modules, fixed } = grid;
  const bits = [];
  for (const w of codewords) for (let i = 7; i >= 0; i--) bits.push((w >>> i) & 1);
  let k = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (fixed[row][c]) continue;
        modules[row][c] = k < bits.length ? bits[k] === 1 : false;
        k++;
      }
    }
    upward = !upward;
  }
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function finalize(grid, version, mask) {
  const { size, fixed } = grid;
  const modules = grid.modules.map((row) => row.slice());
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!fixed[r][c] && MASKS[mask](r, c)) modules[r][c] = !modules[r][c];
  const format = ((0b01 << 3 | mask) << 10 | bch(0b01 << 3 | mask, 0x537, 10)) ^ 0x5412;
  const bit = (i) => ((format >>> i) & 1) === 1;
  for (let i = 0; i < 6; i++) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i < 15; i++) modules[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = bit(i);
  modules[size - 8][8] = true;
  if (version >= 7) {
    const info = (version << 12) | bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const v = ((info >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      modules[a][b] = v;
      modules[b][a] = v;
    }
  }
  return modules;
}

function penalty(m) {
  const n = m.length;
  let score = 0;
  const runs = (get) => {
    for (let i = 0; i < n; i++) {
      let run = 1;
      for (let j = 1; j < n; j++) {
        if (get(i, j) === get(i, j - 1)) run++;
        else { if (run >= 5) score += run - 2; run = 1; }
      }
      if (run >= 5) score += run - 2;
    }
  };
  runs((i, j) => m[i][j]);
  runs((i, j) => m[j][i]);
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = m[r][c];
    if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
  }
  const pat = [true, false, true, true, true, false, true, false, false, false, false];
  const rev = pat.slice().reverse();
  const match = (get, i, j, p) => p.every((v, k) => get(i, j + k) === v);
  for (let i = 0; i < n; i++) for (let j = 0; j + 11 <= n; j++) {
    if (match((a, b) => m[a][b], i, j, pat) || match((a, b) => m[a][b], i, j, rev)) score += 40;
    if (match((a, b) => m[b][a], i, j, pat) || match((a, b) => m[b][a], i, j, rev)) score += 40;
  }
  let dark = 0;
  for (const row of m) for (const v of row) if (v) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

function encode(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  const version = pickVersion(bytes.length);
  const words = dataCodewords(bytes, version);
  const grid = makeGrid(version);
  placeData(grid, words);
  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = finalize(grid, version, mask);
    const s = penalty(m);
    if (s < bestScore) { bestScore = s; best = m; }
  }
  return best;
}

function toTerminal(modules, quiet = 2) {
  const n = modules.length + quiet * 2;
  const at = (r, c) => {
    const rr = r - quiet;
    const cc = c - quiet;
    return rr >= 0 && cc >= 0 && rr < modules.length && cc < modules.length && modules[rr][cc];
  };
  const lines = [];
  for (let r = 0; r < n; r += 2) {
    let line = '';
    for (let c = 0; c < n; c++) {
      const top = at(r, c);
      const bottom = r + 1 < n ? at(r + 1, c) : false;
      line += `\x1b[${top ? 30 : 97};${bottom ? 40 : 107}m▀`;
    }
    lines.push(`${line}\x1b[0m`);
  }
  return lines.join('\n');
}

module.exports = { encode, toTerminal };
