/* Generates the app's PNG icons (no external deps) — a golf flag on a
 * fairway-green field, in the golf-course palette. Run: node scripts/gen-icons.js
 * Produces public/icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon}.png
 */
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "public", "icons");
fs.mkdirSync(OUT, { recursive: true });

// palette
const FAIRWAY = [27, 67, 50];
const TURF = [82, 121, 111];
const SAND = [232, 220, 196];
const GOLD = [201, 162, 39];
const POLE = [240, 240, 235];
const CREAM = [250, 247, 240];

function blend(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}

// Draw the icon into an RGBA buffer at the given size. `pad` insets the artwork
// (used for the maskable safe zone).
function drawIcon(size, pad) {
  pad = pad || 0;
  const buf = Buffer.alloc(size * size * 4);
  const inner = size - pad * 2;

  function px(x, y, rgb, a) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = rgb[0]; buf[i + 1] = rgb[1]; buf[i + 2] = rgb[2];
    buf[i + 3] = a == null ? 255 : a;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // background: vertical fairway gradient
      const t = y / size;
      let c = blend(FAIRWAY, TURF, t * 0.5);
      px(x, y, c);
    }
  }

  // coordinate helpers in the inner (padded) area
  const gx = (u) => Math.round(pad + u * inner);
  const gy = (v) => Math.round(pad + v * inner);

  // sand green (putting green ellipse) near the bottom
  const cxg = gx(0.5), cyg = gy(0.74), rgx = inner * 0.34, rgy = inner * 0.12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - cxg) / rgx, dy = (y - cyg) / rgy;
      if (dx * dx + dy * dy <= 1) px(x, y, blend(SAND, CREAM, 0.15));
    }
  }

  // flag pole
  const poleX = gx(0.5);
  const poleTop = gy(0.14);
  const poleBottom = gy(0.74);
  const poleW = Math.max(2, Math.round(inner * 0.018));
  for (let y = poleTop; y <= poleBottom; y++) {
    for (let x = poleX - poleW; x <= poleX + poleW; x++) px(x, y, POLE);
  }

  // hole (dark) at pole base
  const holeY = gy(0.74);
  for (let x = poleX - Math.round(inner * 0.05); x <= poleX + Math.round(inner * 0.05); x++) {
    for (let y = holeY - 2; y <= holeY + 3; y++) {
      const dx = (x - poleX) / (inner * 0.05);
      if (dx * dx <= 1) px(x, y, [20, 30, 22]);
    }
  }

  // triangular gold flag pointing right
  const flagTopY = poleTop;
  const flagH = Math.round(inner * 0.20);
  const flagW = Math.round(inner * 0.30);
  for (let dy = 0; dy < flagH; dy++) {
    // triangle: full width at top, narrowing to point at middle
    const frac = 1 - Math.abs(dy - flagH / 2) / (flagH / 2);
    const w = Math.round(flagW * frac);
    for (let dx = 0; dx < w; dx++) {
      px(poleX + poleW + dx, flagTopY + dy, GOLD);
    }
  }

  // ball on the green (small white circle)
  const bx = gx(0.34), by = gy(0.72), br = Math.max(2, inner * 0.035);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - bx, dy = y - by;
      if (dx * dx + dy * dy <= br * br) px(x, y, [252, 252, 250]);
    }
  }

  return buf;
}

// ---- minimal PNG encoder ----
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePNG(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter type none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

function write(name, size, pad) {
  const rgba = drawIcon(size, pad);
  fs.writeFileSync(path.join(OUT, name), encodePNG(size, rgba));
  console.log("wrote", name, size + "x" + size);
}

write("icon-192.png", 192, 0);
write("icon-512.png", 512, 0);
write("icon-maskable-512.png", 512, Math.round(512 * 0.12)); // ~12% safe-zone padding
write("apple-touch-icon.png", 180, 0);
console.log("done");
