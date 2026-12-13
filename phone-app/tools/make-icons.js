import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const BG = [17, 17, 17];
const PAPER = [255, 255, 255];
const LINE = [150, 150, 150];

let crcTable = null;

function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

export function encodePng(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      raw[row + 1 + x * 3] = r;
      raw[row + 2 + x * 3] = g;
      raw[row + 3 + x * 3] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function glyph(size, scale) {
  const page = size * scale;
  const left = (size - page * 0.62) / 2;
  const top = (size - page * 0.78) / 2;
  const w = page * 0.62;
  const hgt = page * 0.78;
  const lines = 5;
  const thick = Math.max(1, Math.round(size / 96));
  return (x, y) => {
    if (x < left || x >= left + w || y < top || y >= top + hgt) return BG;
    const rel = (y - top) / hgt;
    for (let i = 1; i <= lines; i++) {
      const ly = (i / (lines + 1)) * hgt + top;
      if (Math.abs(y - ly) < thick / 2 + 0.5 && x > left + w * 0.12 && x < left + w * 0.88 && rel > 0.1) return LINE;
    }
    return PAPER;
  };
}

export function build(outDir = OUT) {
  fs.mkdirSync(outDir, { recursive: true });
  const targets = [
    ['icon-192.png', 192, 1],
    ['icon-512.png', 512, 1],
    ['icon-maskable-512.png', 512, 0.72],
  ];
  const written = [];
  for (const [name, size, scale] of targets) {
    const file = path.join(outDir, name);
    fs.writeFileSync(file, encodePng(size, glyph(size, scale)));
    written.push(file);
  }
  return written;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) for (const f of build(process.argv[2] ? path.resolve(process.argv[2]) : OUT)) console.log(f);
