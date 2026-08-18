/**
 * Generates `media/icon.png`, the marketplace tile.
 *
 * Written rather than committed as a binary so the mark can be regenerated
 * when the palette moves, and so nothing has to be pulled in to draw it —
 * `zlib` is a builtin and PNG's simplest form is a few dozen lines.
 *
 * The mark is the dashboard's own graphite surface with a concentric pulse in
 * the primary accent: the same idea as the `$(pulse)` codicon on the command,
 * so the tile and the palette entry read as one thing.
 */
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 128;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Straight sRGB, matching the graphite theme's background and primary. */
const BG = [24, 26, 33];
const RING = [126, 168, 255];
const CORE = [186, 213, 255];

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/** Coverage of a disc edge across one pixel, so the curves are not stepped. */
function ringAlpha(dist, radius, halfWidth) {
  const edge = Math.abs(dist - radius);
  return Math.max(0, Math.min(1, (halfWidth - edge) / 1.5 + 0.5));
}

function pixels() {
  const rows = [];
  const c = (SIZE - 1) / 2;
  const corner = 26;

  for (let y = 0; y < SIZE; y++) {
    // Each scanline is prefixed with its filter type; 0 means "none".
    const row = [0];
    for (let x = 0; x < SIZE; x++) {
      const dx = x - c;
      const dy = y - c;
      const dist = Math.hypot(dx, dy);

      let rgb = BG;
      // Two rings and a solid core.
      for (const [radius, width, colour] of [
        [50, 3, RING],
        [34, 3, RING],
      ]) {
        const a = ringAlpha(dist, radius, width / 2);
        if (a > 0) rgb = mix(rgb, colour, a * 0.85);
      }
      const coreA = Math.max(0, Math.min(1, (14 - dist) / 1.5 + 0.5));
      if (coreA > 0) rgb = mix(rgb, CORE, coreA);

      // Rounded-rect mask, so the tile is not a hard square.
      const ox = Math.abs(dx) - (SIZE / 2 - corner);
      const oy = Math.abs(dy) - (SIZE / 2 - corner);
      const outside =
        ox > 0 && oy > 0 ? Math.hypot(ox, oy) - corner : Math.max(ox, oy) - corner;
      const alpha = Math.max(0, Math.min(1, -outside + 0.5)) * 255;

      row.push(rgb[0], rgb[1], rgb[2], Math.round(alpha));
    }
    rows.push(Buffer.from(row));
  }
  return Buffer.concat(rows);
}

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type: RGBA
// 10..12 stay zero: deflate, adaptive filtering, no interlace.

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(pixels(), { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = path.join(root, "media", "icon.png");
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, png);
console.log(`wrote ${out} (${SIZE}x${SIZE}, ${png.length} bytes)`);
