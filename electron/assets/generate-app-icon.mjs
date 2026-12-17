// Draws the app icon: the website favicon (a violet dot on an off-white tile)
// on the macOS icon grid. Pure Node, no dependencies; `iconutil` ships with macOS.
import { deflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Geometry on a 1024 canvas. The tile follows the macOS icon grid; the dot keeps
// the favicon proportion (radius 6 of a 32 tile).
const CANVAS = 1024;
const TILE_SIZE = 824;
const TILE_RADIUS = 185;
const DOT_RADIUS = (6 / 32) * TILE_SIZE;
const EDGE_WIDTH = 2;
const SHADOW_OFFSET = 12;
const SHADOW_BLUR = 28;
const SHADOW_OPACITY = 0.2;

const TILE_COLOR = [0xfd, 0xfd, 0xfc];
const EDGE_COLOR = [0xd4, 0xd4, 0xd8];
const DOT_COLOR = [0x7c, 0x3a, 0xed];

export const ICON_SIZES = [16, 32, 64, 128, 256, 512, 1024];

const ICONSET_FILES = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
];

const clamp01 = (value) => Math.min(Math.max(value, 0), 1);
const mix = (from, to, amount) => from.map((channel, index) => channel + (to[index] - channel) * amount);

/** Signed distance to the tile, in canvas units: negative inside. */
function tileDistance(x, y, offsetY) {
  const half = TILE_SIZE / 2;
  const qx = Math.abs(x - CANVAS / 2) - (half - TILE_RADIUS);
  const qy = Math.abs(y - CANVAS / 2 - offsetY) - (half - TILE_RADIUS);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - TILE_RADIUS;
}

/**
 * Colour of one pixel of the icon rendered at `size`, as straight RGBA bytes.
 * Edges are anti-aliased from the signed distance, so no supersampling is needed.
 */
export function pixelAt(px, py, size) {
  const scale = size / CANVAS;
  const x = (px + 0.5) / scale;
  const y = (py + 0.5) / scale;

  const tileDepth = tileDistance(x, y, 0);
  const tileCoverage = clamp01(0.5 - tileDepth * scale);

  // A hairline thinner than a pixel would vanish or flicker at small sizes.
  const edgeWidth = Math.max(EDGE_WIDTH, 0.75 / scale);
  const edgeAmount = clamp01(0.5 + (tileDepth + edgeWidth) * scale);
  const dotCoverage = clamp01(0.5 - (Math.hypot(x - CANVAS / 2, y - CANVAS / 2) - DOT_RADIUS) * scale);
  const tileColor = mix(mix(TILE_COLOR, EDGE_COLOR, edgeAmount), DOT_COLOR, dotCoverage);

  // The shadow lets the pale tile read on a white Dock.
  const shadowDistance = Math.max(tileDistance(x, y, SHADOW_OFFSET), 0);
  const shadowAlpha = SHADOW_OPACITY * clamp01(1 - shadowDistance / SHADOW_BLUR) ** 2;

  const shadowShare = shadowAlpha * (1 - tileCoverage);
  const alpha = tileCoverage + shadowShare;
  if (alpha === 0) return [0, 0, 0, 0];

  const color = tileColor.map((channel) => (channel * tileCoverage) / alpha);
  return [...color.map(Math.round), Math.round(alpha * 255)];
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;

  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x += 1) {
      row.set(pixels[y * size + x], 1 + x * 4);
    }
    rows.push(row);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function renderIcon(size) {
  const pixels = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      pixels.push(pixelAt(x, y, size));
    }
  }
  return encodePng(size, pixels);
}

function generate() {
  const outputDirectory = dirname(fileURLToPath(import.meta.url));
  const png = new Map(ICON_SIZES.map((size) => [size, renderIcon(size)]));
  const scratch = mkdtempSync(join(tmpdir(), 'dotanote-icon-'));

  try {
    const iconset = join(scratch, 'icon.iconset');
    mkdirSync(iconset);
    for (const [name, size] of ICONSET_FILES) {
      writeFileSync(join(iconset, name), png.get(size));
    }
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(outputDirectory, 'icon.icns')]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  writeFileSync(join(outputDirectory, 'icon.png'), png.get(1024));
  console.log(`Wrote icon.icns and icon.png to ${outputDirectory}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generate();
}
