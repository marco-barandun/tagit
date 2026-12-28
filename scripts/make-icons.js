// node scripts/make-icons.js — draws the tagit leaf on green into icons/*.png (no dependencies).
// The leaf is the web app's logo path (viewBox 0 0 32 32), flattened to a polygon and filled with 4×4 supersampling.
const fs = require("fs"), path = require("path"), zlib = require("zlib");

// M25 6 C13 6 7 13 7 22 c0 1 0 2 .3 3 C10 18 16 14 22 12 c-5 3-9 7-11 14 c10 1 16-6 16-16 0-2 0-3-2-4z, made absolute
const curves = [[[25, 6], [13, 6], [7, 13], [7, 22]], [[7, 22], [7, 23], [7, 24], [7.3, 25]], [[7.3, 25], [10, 18], [16, 14], [22, 12]],
  [[22, 12], [17, 15], [13, 19], [11, 26]], [[11, 26], [21, 27], [27, 20], [27, 10]], [[27, 10], [27, 8], [27, 7], [25, 6]]];
const leaf = curves.flatMap(([a, b, c, d]) => Array.from({ length: 24 }, (_, i) => {
  const t = i / 24, u = 1 - t;
  return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
}));
// Where a horizontal line at y crosses the outline, sorted: a point is inside when an odd number lie left of it.
const crossings = (poly, y) => {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)) xs.push((xj - xi) * (y - yi) / (yj - yi) + xi);
  }
  return xs.sort((a, b) => a - b);
};

function icon(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4), radius = maskable ? 0 : size * 0.22;
  const leafSize = size * (maskable ? 0.5 : 0.62), s = leafSize / 22, ox = size / 2 - 16 * s, oy = size / 2 - 15.5 * s;
  const inRect = (x, y) => {
    const dx = Math.max(radius - x, 0, x - (size - radius)), dy = Math.max(radius - y, 0, y - (size - radius));
    return dx * dx + dy * dy <= radius * radius;
  };
  for (let y = 0; y < size; y++) {
    const rows = [0, 1, 2, 3].map(sy => crossings(leaf, (y + (sy + 0.5) / 4 - oy) / s).map(cx => cx * s + ox));
    for (let x = 0; x < size; x++) {
    let bg = 0, fg = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
      if (!inRect(px, py)) continue;
      bg++;
      if (rows[sy].filter(cx => cx < px).length % 2) fg++;
    }
    const a = bg / 16, f = bg ? fg / bg : 0, o = (y * size + x) * 4;
    rgba[o] = Math.round(0x2f + (255 - 0x2f) * f); rgba[o + 1] = Math.round(0x6b + (255 - 0x6b) * f);
    rgba[o + 2] = Math.round(0x47 + (255 - 0x47) * f); rgba[o + 3] = Math.round(255 * a);
    }
  }
  const raw = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), rgba.subarray(y * size * 4, (y + 1) * size * 4)])));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const dir = path.join(__dirname, "../icons");
fs.mkdirSync(dir, { recursive: true });
for (const [name, size, maskable] of [["icon-180", 180, true], ["icon-192", 192, false], ["icon-512", 512, false], ["icon-maskable-512", 512, true]]) {
  fs.writeFileSync(path.join(dir, name + ".png"), icon(size, maskable));
  console.log(name, size);
}
