// Generates the Cheshire app + tray icons (pure Node, no dependencies).
// An eye on a dark rounded tile: "only you can see it".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Signed-distance helpers (normalized coordinates, -0.5..0.5)
function sdRoundRect(px, py, hx, hy, r) {
  const qx = Math.abs(px) - (hx - r);
  const qy = Math.abs(py) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const inEllipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

function sample(x, y) {
  // returns [r,g,b,a] 0..1
  if (sdRoundRect(x, y, 0.47, 0.47, 0.21) > 0) return null;
  // tile background: vertical gradient
  const g = y + 0.5;
  let r = 0.055 + 0.035 * (1 - g), gg = 0.085 + 0.05 * (1 - g), b = 0.17 + 0.09 * (1 - g);
  // subtle inner border
  if (sdRoundRect(x, y, 0.47, 0.47, 0.21) > -0.014) { r = 0.14; gg = 0.24; b = 0.42; }
  // glow behind eye
  const d = Math.hypot(x, y + 0.02);
  if (d < 0.34) {
    const k = (1 - d / 0.34) ** 2 * 0.28;
    r = r * (1 - k) + 0.13 * k; gg = gg * (1 - k) + 0.78 * k; b = b * (1 - k) + 0.95 * k;
  }
  // eye white (almond-ish ellipse)
  if (inEllipse(x, y, 0, -0.015, 0.30, 0.175)) { r = 0.91; gg = 0.96; b = 1.0; }
  // iris
  if (inCircle(x, y, 0.015, -0.015, 0.135)) { r = 0.08; gg = 0.80; b = 0.92; }
  // iris ring
  const irisEdge = Math.abs(Math.hypot(x - 0.015, y + 0.015) - 0.135);
  if (irisEdge < 0.016 && irisEdge > 0) { r = 0.04; gg = 0.55; b = 0.68; }
  // pupil
  if (inCircle(x, y, 0.015, -0.015, 0.062)) { r = 0.03; gg = 0.05; b = 0.09; }
  // highlight
  if (inCircle(x, y, -0.03, -0.055, 0.028)) { r = 1; gg = 1; b = 1; }
  return [r, gg, b, 1];
}

function render(size) {
  const out = Buffer.alloc(size * size * 4);
  const SS = 3; // supersampling for anti-aliasing
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let ar = 0, ag = 0, ab = 0, aa = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size - 0.5;
          const y = (py + (sy + 0.5) / SS) / size - 0.5;
          const c = sample(x, y);
          if (c) { ar += c[0]; ag += c[1]; ab += c[2]; aa += 1; }
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const a = aa / n;
      out[i] = aa ? Math.round((ar / aa) * 255) : 0;
      out[i + 1] = aa ? Math.round((ag / aa) * 255) : 0;
      out[i + 2] = aa ? Math.round((ab / aa) * 255) : 0;
      out[i + 3] = Math.round(a * 255);
    }
  }
  return encodePNG(size, size, out);
}

const outDir = path.join(__dirname, '..', 'src', 'assets');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), render(512));
fs.writeFileSync(path.join(outDir, 'icon-256.png'), render(256));
fs.writeFileSync(path.join(outDir, 'tray.png'), render(32));
fs.writeFileSync(path.join(outDir, 'tray-16.png'), render(16));
console.log('icons written to', outDir);
