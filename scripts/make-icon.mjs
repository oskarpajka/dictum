#!/usr/bin/env node
/**
 * Generate build/icon.png: a 512x512 microphone-in-front-of-waveform icon,
 * drawn with simple shape math and written as a PNG using only node:zlib.
 *
 *   node scripts/make-icon.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const SIZE = 512;
const OUT = resolve('build/icon.png');

// ---------- shape helpers (signed distance, negative = inside) ----------

/** Distance to a rounded rectangle centred at (cx, cy) with half sizes (hx, hy). */
function roundRect(x, y, cx, cy, hx, hy, r) {
  const dx = Math.abs(x - cx) - (hx - r);
  const dy = Math.abs(y - cy) - (hy - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

/** Distance to a ring (annulus) of the given radius and half-thickness. */
function ring(x, y, cx, cy, radius, halfThickness) {
  return Math.abs(Math.hypot(x - cx, y - cy) - radius) - halfThickness;
}

/** 1 inside the shape, 0 outside, with one pixel of anti-aliasing. */
function coverage(sdf) {
  return Math.min(Math.max(0.5 - sdf, 0), 1);
}

// ---------- the icon: indigo gradient tile, white mic, white sound arcs ----------

function background(x, y) {
  const d = roundRect(x, y, 256, 256, 256, 256, 104);
  const t = y / SIZE; // vertical gradient, lighter at the top
  const color = [98 + (56 - 98) * t, 100 + (48 - 100) * t, 248 + (178 - 248) * t];
  return { alpha: coverage(d), color };
}

function microphone(x, y) {
  const capsule = roundRect(x, y, 256, 210, 28, 72, 28);
  const cradle = ring(x, y, 256, 208, 69, 5); // U-shaped holder around the capsule
  const inCradle = y >= 214 ? cradle : 1e9;
  const stem = roundRect(x, y, 256, 306, 5, 26, 4);
  const base = roundRect(x, y, 256, 346, 28, 5, 5);
  return Math.min(capsule, inCradle, stem, base);
}

function soundWaves(x, y) {
  const inner = ring(x, y, 256, 208, 102, 4);
  const outer = ring(x, y, 256, 208, 134, 4);
  const besideMic = Math.abs(x - 256) > 92 && Math.abs(y - 208) < 112 ? -1 : 1e9;
  return Math.max(Math.min(inner, outer), besideMic);
}

function pixel(x, y) {
  const bg = background(x, y);
  let [r, g, b] = bg.color;
  let a = bg.alpha;
  for (const shape of [microphone(x, y), soundWaves(x, y)]) {
    const c = coverage(shape);
    r = r * (1 - c) + 255 * c;
    g = g * (1 - c) + 255 * c;
    b = b * (1 - c) + 255 * c;
    a = a * (1 - c) + c;
  }
  return [Math.round(r), Math.round(g), Math.round(b), Math.round(a * 255)];
}

// ---------- minimal PNG writer ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function encodePng(pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  const raw = Buffer.concat(
    pixels.map((row) => Buffer.concat([Buffer.from([0]), Buffer.from(row.flat())])), // 0 = no filter
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- go ----------

const rows = [];
for (let y = 0; y < SIZE; y += 1) {
  const row = [];
  for (let x = 0; x < SIZE; x += 1) row.push(pixel(x, y));
  rows.push(row);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, encodePng(rows));
process.stderr.write(`wrote ${OUT} (${SIZE}x${SIZE})\n`);
