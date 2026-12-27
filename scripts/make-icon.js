// Draws the Binder Shelf icon (a ring binder with four coloured card pockets on a purple tile) and writes
// assets/generated/icon.png and assets/generated/icon.ico. No extra packages needed.
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const outDir = path.join(__dirname, '..', 'assets', 'generated');
fs.mkdirSync(outDir, { recursive: true });

// Signed distance to a rounded rectangle centred at (cx, cy), rotated by angle.
function roundRect(x, y, cx, cy, w, h, r, angle) {
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  const dx = x - cx;
  const dy = y - cy;
  const px = Math.abs(dx * c - dy * s) - (w / 2 - r);
  const py = Math.abs(dx * s + dy * c) - (h / 2 - r);
  return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - r;
}

function mix(a, b, t) {
  return a.map((v, i) => v + (b[i] - v) * t);
}

function cover(d, px) {
  return Math.min(1, Math.max(0, 0.5 - d / px));
}

function draw(size) {
  const buf = Buffer.alloc(size * size * 4);
  const u = 1 / size;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * u;
      const y = (j + 0.5) * u;
      let col = [0, 0, 0];
      let alpha = 0;
      const layer = (d, c) => {
        const a = cover(d, u);
        col = mix(col, c, a);
        alpha = alpha + a * (1 - alpha);
      };
      // Tile
      layer(roundRect(x, y, 0.5, 0.5, 0.94, 0.94, 0.2, 0), mix([74, 44, 120], [32, 20, 58], y));
      // Binder: gold edge, dark cover, darker spine on the left
      layer(roundRect(x, y, 0.53, 0.5, 0.7, 0.8, 0.06, 0), [236, 186, 80]);
      layer(roundRect(x, y, 0.53, 0.5, 0.64, 0.74, 0.04, 0), [36, 26, 56]);
      layer(roundRect(x, y, 0.255, 0.5, 0.11, 0.74, 0.03, 0), [22, 16, 36]);
      // Three rings on the spine
      for (const ry of [0.27, 0.5, 0.73]) {
        const d = Math.hypot(x - 0.255, y - ry);
        layer(Math.abs(d - 0.04) - 0.014, [214, 218, 226]);
      }
      // Four card pockets, one colour per game: Magic gold, Pokémon red, Yu-Gi-Oh! purple, Lorcana blue
      const pockets = [
        [0.46, 0.33, [226, 176, 74]],
        [0.68, 0.33, [222, 58, 46]],
        [0.46, 0.67, [140, 92, 200]],
        [0.68, 0.67, [70, 120, 210]],
      ];
      for (const [px, py, c] of pockets) {
        layer(roundRect(x, y, px, py, 0.17, 0.24, 0.025, 0), c);
        layer(roundRect(x, y, px, py, 0.12, 0.19, 0.015, 0), mix(c, [255, 255, 255], 0.35));
      }
      const k = (j * size + i) * 4;
      // Colours were mixed onto black, so un-premultiply.
      const a = Math.max(alpha, 1e-6);
      buf[k] = Math.round(Math.min(255, col[0] / a));
      buf[k + 1] = Math.round(Math.min(255, col[1] / a));
      buf[k + 2] = Math.round(Math.min(255, col[2] / a));
      buf[k + 3] = Math.round(alpha * 255);
    }
  }
  return buf;
}

// ---- PNG writer ----
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b) {
  let c = -1;
  for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- ICO writer (PNG images inside, supported since Windows Vista) ----
const sizes = [256, 64, 48, 32, 16];
const images = sizes.map((s) => png(s, draw(s)));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  header[e] = s === 256 ? 0 : s;
  header[e + 1] = s === 256 ? 0 : s;
  header[e + 2] = 0;
  header[e + 3] = 0;
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(outDir, 'icon.ico'), Buffer.concat([header, ...images]));
fs.writeFileSync(path.join(outDir, 'icon.png'), images[0]);
console.log('Icon written to', outDir);
