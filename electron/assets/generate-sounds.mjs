// Writes the two feedback blips: soft sine tones of about 80 ms at low volume,
// rising for the start and falling for the stop.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outputDirectory = dirname(fileURLToPath(import.meta.url));
const SAMPLE_RATE = 44100;
const DURATION_S = 0.08;
const PEAK = 0.18;
const FADE_S = 0.015;

function encodeWav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((value, index) => data.writeInt16LE(Math.round(value * 32767), index * 2));

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);

  return Buffer.concat([header, data]);
}

/** A sine that glides between two pitches, faded in and out so it never clicks. */
function blip(fromHz, toHz) {
  const count = Math.round(SAMPLE_RATE * DURATION_S);
  const samples = new Float32Array(count);
  let phase = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const frequency = fromHz + ((toHz - fromHz) * i) / count;
    phase += (2 * Math.PI * frequency) / SAMPLE_RATE;
    const fade = Math.min(1, t / FADE_S, (DURATION_S - t) / FADE_S);
    samples[i] = Math.sin(phase) * PEAK * fade;
  }

  return samples;
}

mkdirSync(outputDirectory, { recursive: true });
writeFileSync(join(outputDirectory, 'sound-start.wav'), encodeWav(blip(660, 880)));
writeFileSync(join(outputDirectory, 'sound-stop.wav'), encodeWav(blip(880, 660)));
