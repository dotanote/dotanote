import { readFileSync } from 'node:fs';

/**
 * Reads a 16-bit PCM mono WAV into float samples in [-1, 1).
 *
 * The chunks are walked instead of assuming a 44-byte header, because ffmpeg
 * writes a LIST chunk before the audio.
 */
export function readWav(filePath) {
  const bytes = readFileSync(filePath);
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Not a WAV file: ${filePath}`);
  }

  let format = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (id === 'fmt ') {
      format = {
        channels: bytes.readUInt16LE(body + 2),
        sampleRate: bytes.readUInt32LE(body + 4),
        bitsPerSample: bytes.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      if (!format || format.channels !== 1 || format.bitsPerSample !== 16) {
        throw new Error(`Expected 16-bit mono PCM: ${filePath}`);
      }
      const count = Math.floor(Math.min(size, bytes.length - body) / 2);
      const samples = new Float32Array(count);
      for (let index = 0; index < count; index += 1) {
        samples[index] = bytes.readInt16LE(body + index * 2) / 32768;
      }
      return { samples, sampleRate: format.sampleRate, duration: count / format.sampleRate };
    }

    offset = body + size + (size % 2);
  }

  throw new Error(`No audio data in ${filePath}`);
}
