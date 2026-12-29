// Draws the menu bar icons: black shapes on transparent, which macOS tints for
// light and dark menu bars when the file name ends in "Template".
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outputDirectory = dirname(fileURLToPath(import.meta.url));
const BASE_SIZE = 18;
const SUPERSAMPLE = 4;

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

function encodePng(size, alpha) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;

  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x += 1) {
      row[1 + x * 4 + 3] = alpha[y * size + x];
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

/** Distance helpers on a 18 x 18 grid, so every icon is drawn once for both sizes. */
const roundedBar = (x, y, cx, top, bottom, half) => {
  const clampedY = Math.min(Math.max(y, top + half), bottom - half);
  return Math.hypot(x - cx, y - clampedY) <= half;
};
const ring = (x, y, cx, cy, outer, inner) => {
  const distance = Math.hypot(x - cx, y - cy);
  return distance <= outer && distance >= inner;
};
const segment = (x, y, x1, y1, x2, y2, half) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.min(Math.max(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0), 1);
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= half;
};

const microphoneOutline = (x, y) =>
  (roundedBar(x, y, 9, 2, 11, 3) && !roundedBar(x, y, 9, 3.4, 9.6, 1.6)) ||
  (ring(x, y, 9, 8.5, 5.6, 4.4) && y > 8.5) ||
  segment(x, y, 9, 14, 9, 16, 0.65) ||
  segment(x, y, 6.5, 16, 11.5, 16, 0.65);

const microphoneSolid = (x, y) =>
  roundedBar(x, y, 9, 2, 11, 3) ||
  (ring(x, y, 9, 8.5, 5.6, 4.4) && y > 8.5) ||
  segment(x, y, 9, 14, 9, 16, 0.65) ||
  segment(x, y, 6.5, 16, 11.5, 16, 0.65);

// The idle outline with a slash through it, the usual "off" mark. The slash is
// cut out of the microphone first so the two strokes stay readable at 18 px.
const slash = (x, y, half) => segment(x, y, 3, 15.5, 15, 2.5, half);
const microphoneOff = (x, y) => (microphoneOutline(x, y) && !slash(x, y, 1.9)) || slash(x, y, 0.8);

const waveform = (x, y) =>
  [
    [3.5, 6, 12],
    [6.25, 3.5, 14.5],
    [9, 2, 16],
    [11.75, 3.5, 14.5],
    [14.5, 6, 12],
  ].some(([cx, top, bottom]) => roundedBar(x, y, cx, top, bottom, 0.9));

const loadingArc = (x, y) => {
  if (!ring(x, y, 9, 9, 6.6, 5.0)) return false;
  const angle = (Math.atan2(y - 9, x - 9) * 180) / Math.PI;
  // A gap in the ring at the top right reads as "working".
  return !(angle > -80 && angle < -10);
};

const icons = {
  idle: microphoneOutline,
  recording: microphoneSolid,
  transcribing: waveform,
  loading: loadingArc,
  inactive: microphoneOff,
};

function render(shape, scale) {
  const size = BASE_SIZE * scale;
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  const alpha = new Uint8Array(size * size);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let covered = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const x = (px + (sx + 0.5) / SUPERSAMPLE) / scale;
          const y = (py + (sy + 0.5) / SUPERSAMPLE) / scale;
          if (shape(x, y)) covered += 1;
        }
      }
      alpha[py * size + px] = Math.round((covered / samples) * 255);
    }
  }

  return encodePng(size, alpha);
}

mkdirSync(outputDirectory, { recursive: true });
for (const [state, shape] of Object.entries(icons)) {
  writeFileSync(join(outputDirectory, `tray-${state}Template.png`), render(shape, 1));
  writeFileSync(join(outputDirectory, `tray-${state}Template@2x.png`), render(shape, 2));
}
console.log(`Wrote ${Object.keys(icons).length * 2} tray icons to ${outputDirectory}`);
