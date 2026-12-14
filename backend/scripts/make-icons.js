// Generates the PNG app icons (needed for PWA install and the Android APK) with no dependencies.
// Run from backend/: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const BG = [11, 33, 23];
const GREEN = [47, 191, 113];
const LIGHT = [228, 243, 234];

// Shapes in the same 64x64 space as frontend/icons/icon.svg
const shapes = [
  { color: GREEN, hit: (x, y) => y >= 14 && y <= 22 && x >= 17 - (y - 14) * (3 / 8) && x <= 47 + (y - 14) * (3 / 8) },
  { color: LIGHT, hit: (x, y) => x >= 20 && x <= 26 && y >= 38 && y <= 50 },
  { color: LIGHT, hit: (x, y) => x >= 29 && x <= 35 && y >= 33 && y <= 50 },
  { color: GREEN, hit: (x, y) => x >= 38 && x <= 44 && y >= 29 && y <= 50 }
];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function render(size, { maskable }) {
  const ss = 4; // supersampling for smooth edges
  const scale = maskable ? 0.72 : 1; // keep artwork inside the maskable safe zone
  const radius = maskable ? 0 : 16;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const u = ((px + (sx + 0.5) / ss) / size) * 64;
        const v = ((py + (sy + 0.5) / ss) / size) * 64;
        // rounded-square background
        const cx = Math.max(radius - u, 0, u - (64 - radius));
        const cy = Math.max(radius - v, 0, v - (64 - radius));
        if (radius && cx * cx + cy * cy > radius * radius) continue;
        const x = 32 + (u - 32) / scale;
        const y = 32 + (v - 32) / scale;
        const shape = shapes.find(s => s.hit(x, y));
        const col = shape ? shape.color : BG;
        r += col[0]; g += col[1]; b += col[2]; a += 255;
      }
      const n = ss * ss;
      const i = py * (size * 4 + 1) + 1 + px * 4;
      const cover = a / n / 255;
      raw[i] = cover ? r / (n * cover) : 0;
      raw[i + 1] = cover ? g / (n * cover) : 0;
      raw[i + 2] = cover ? b / (n * cover) : 0;
      raw[i + 3] = a / n;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const OUT = fileURLToPath(new URL('../../frontend/icons/', import.meta.url));
mkdirSync(OUT, { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(`${OUT}icon-${size}.png`, render(size, { maskable: false }));
  writeFileSync(`${OUT}maskable-${size}.png`, render(size, { maskable: true }));
}
console.log('Icons written to', OUT);
