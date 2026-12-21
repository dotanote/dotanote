import { describe, expect, it } from 'vitest';

import { splitAtQuietPoints } from '../lib/audio-chunks';

const RATE = 16000;

/** A steady square wave: loud everywhere, so only an explicit gap is quiet. */
function tone(seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = index % 36 < 18 ? 0.5 : -0.5;
  }
  return samples;
}

function silenceBetween(samples: Float32Array, fromSeconds: number, toSeconds: number) {
  samples.fill(0, Math.round(fromSeconds * RATE), Math.round(toSeconds * RATE));
}

function join(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const joined = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}

describe('splitAtQuietPoints', () => {
  it('returns no chunks for no audio', () => {
    expect(splitAtQuietPoints(new Float32Array(0))).toEqual([]);
  });

  it('keeps audio of 25 seconds or less as one chunk', () => {
    const short = tone(10);
    const exact = tone(25);

    expect(splitAtQuietPoints(short)).toHaveLength(1);
    expect(splitAtQuietPoints(short)[0].length).toBe(short.length);
    expect(splitAtQuietPoints(exact)).toHaveLength(1);
  });

  it('never makes a chunk longer than 25 seconds, and none empty', () => {
    const chunks = splitAtQuietPoints(tone(100));

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(25 * RATE);
    }
  });

  it('covers every sample exactly once, in order, with no loss or overlap', () => {
    const samples = tone(77.3);
    silenceBetween(samples, 20, 20.2);
    silenceBetween(samples, 41, 41.3);

    const chunks = splitAtQuietPoints(samples);

    expect(chunks.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(samples.length);
    const joined = join(chunks);
    expect(joined.findIndex((value, index) => value !== samples[index])).toBe(-1);
  });

  it('cuts inside the quiet gap near the end of the chunk', () => {
    const samples = tone(40);
    silenceBetween(samples, 22, 22.1);

    const [first] = splitAtQuietPoints(samples);

    expect(first.length).toBeGreaterThanOrEqual(22 * RATE);
    expect(first.length).toBeLessThanOrEqual(22.1 * RATE);
  });

  it('picks the quietest of several pauses in the search window', () => {
    const samples = tone(40);
    // A soft pause and a silent one, both in the last seconds of the first chunk.
    for (let index = Math.round(21.5 * RATE); index < Math.round(21.7 * RATE); index += 1) {
      samples[index] *= 0.2;
    }
    silenceBetween(samples, 23.5, 23.6);

    const [first] = splitAtQuietPoints(samples);

    expect(first.length).toBeGreaterThanOrEqual(23.5 * RATE);
    expect(first.length).toBeLessThanOrEqual(23.6 * RATE);
  });

  it('ignores a pause that is earlier than the search window', () => {
    const samples = tone(40);
    silenceBetween(samples, 10, 10.5);

    const [first] = splitAtQuietPoints(samples);

    expect(first.length).toBeGreaterThan(20 * RATE);
  });

  it('splits a tail that is just over the limit into two chunks', () => {
    const chunks = splitAtQuietPoints(tone(25.5));

    expect(chunks).toHaveLength(2);
    expect(chunks[1].length).toBeGreaterThan(0);
  });

  it('handles pure silence without looping or dropping samples', () => {
    const silent = new Float32Array(70 * RATE);

    const chunks = splitAtQuietPoints(silent);

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(silent.length);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(25 * RATE);
  });

  it('honours other limits and sample rates', () => {
    const samples = new Float32Array(30 * 8000).fill(0.3);

    const chunks = splitAtQuietPoints(samples, { sampleRate: 8000, maxChunkSeconds: 10, searchSeconds: 2 });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(10 * 8000);
    expect(chunks.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(samples.length);
  });
});
