#!/usr/bin/env node
/**
 * Draw assets/icon.png — the extension icon Claude Desktop shows.
 *
 * Generated rather than committed as a binary blob: the mark is four
 * rectangles (an engraver's E) on a rounded square, which is a dozen lines of
 * arithmetic and reviewable in a diff, unlike a PNG.
 *
 * Written with zlib alone, no image library: a PNG is a signature, an IHDR, one
 * deflated IDAT of filter-0 scanlines, and an IEND.
 */

import { deflateSync } from 'node:zlib';
import { crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SIZE = 512;

const INK = [24, 24, 27]; // near-black plate
const ETCHED = [244, 244, 245]; // the cut, in paper white
const EDGE = [63, 63, 70]; // a one-pixel bevel so the plate reads as an object

const pixels = Buffer.alloc(SIZE * SIZE * 4); // RGBA

function set(x, y, [r, g, b], a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  pixels[i] = r;
  pixels[i + 1] = g;
  pixels[i + 2] = b;
  pixels[i + 3] = a;
}

/** Distance from (x,y) to a rounded rectangle, negative inside. */
function roundedRectDistance(x, y, left, top, right, bottom, radius) {
  const dx = Math.max(left + radius - x, 0, x - (right - radius));
  const dy = Math.max(top + radius - y, 0, y - (bottom - radius));
  return Math.hypot(dx, dy) - radius;
}

// The plate, antialiased at the corners.
const MARGIN = 24;
const RADIUS = 112;
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const d = roundedRectDistance(x + 0.5, y + 0.5, MARGIN, MARGIN, SIZE - MARGIN, SIZE - MARGIN, RADIUS);
    if (d > 1) continue;
    const coverage = d < 0 ? 1 : 1 - d;
    const colour = d > -2 ? EDGE : INK;
    set(x, y, colour, Math.round(255 * coverage));
  }
}

/** A filled rectangle in the etched colour. */
function cut(left, top, width, height) {
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) set(x, y, ETCHED);
  }
}

// An E: one stem, three arms. The middle arm is shorter, as it is on a serif E,
// which is what stops it reading as a bare bracket at 32 px.
const BAR = 34;
const ARM = 212;
const HEIGHT = 282; // stem plus the bottom arm's thickness
const STEM_X = Math.round((SIZE - ARM) / 2);
const TOP = Math.round((SIZE - HEIGHT) / 2);
const BOTTOM = TOP + HEIGHT - BAR;

cut(STEM_X, TOP, BAR, BOTTOM - TOP + BAR); // stem
cut(STEM_X, TOP, ARM, BAR); // top arm
cut(STEM_X, Math.round((TOP + BOTTOM) / 2), Math.round(ARM * 0.78), BAR); // middle arm
cut(STEM_X, BOTTOM, ARM, BAR); // bottom arm

/* ------------------------------------------------------------------ PNG ---- */

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type: RGBA
// 10-12 stay zero: deflate, adaptive filtering, no interlace.

// Each scanline is prefixed with its filter type; 0 means "no filter", which
// costs a little size and saves a lot of code.
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = join(root, 'assets/icon.png');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);

// eslint-disable-next-line no-console
console.log(`  assets/icon.png — ${SIZE}×${SIZE}, ${(png.length / 1024).toFixed(1)} kB`);
