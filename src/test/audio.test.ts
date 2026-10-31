import { describe, it, expect } from 'vitest';
import {
  TARGET_SAMPLE_RATE,
  audioBufferToMono16k,
  decodeBlobToMono16k,
  downmixToMono,
  resampleToMono,
} from '../lib/audio';

describe('downmixToMono (T4.1)', () => {
  it('averages every channel into a single mono track', () => {
    const left = new Float32Array([1, -1, 0.5]);
    const right = new Float32Array([0, 0, -0.5]);

    const mono = downmixToMono([left, right]);

    expect(mono).toBeInstanceOf(Float32Array);
    expect(Array.from(mono)).toEqual([0.5, -0.5, 0]);
  });

  it('copies a single channel without changing its values', () => {
    const mono = downmixToMono([new Float32Array([0.25, -0.75])]);

    expect(Array.from(mono)).toEqual([0.25, -0.75]);
  });

  it('returns an empty track when there are no channels', () => {
    const mono = downmixToMono([]);

    expect(mono).toBeInstanceOf(Float32Array);
    expect(mono.length).toBe(0);
  });

  it('treats missing samples of shorter channels as silence', () => {
    const mono = downmixToMono([new Float32Array([1, 2]), new Float32Array([3])]);

    expect(Array.from(mono)).toEqual([2, 1]);
  });
});

describe('resampleToMono (T4.1)', () => {
  it('keeps 16 kHz audio at the same length and values', () => {
    const input = new Float32Array([0.1, 0.2, 0.3]);

    const output = resampleToMono(input, TARGET_SAMPLE_RATE);

    expect(output.length).toBe(3);
    expect(output[0]).toBeCloseTo(0.1, 6);
    expect(output[1]).toBeCloseTo(0.2, 6);
    expect(output[2]).toBeCloseTo(0.3, 6);
  });

  it('returns a copy so the caller cannot mutate the source', () => {
    const input = new Float32Array([0.1, 0.2]);

    const output = resampleToMono(input, TARGET_SAMPLE_RATE);
    output[0] = 99;

    expect(input[0]).toBeCloseTo(0.1, 6);
  });

  it('halves the length when going from 32 kHz to 16 kHz', () => {
    const input = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]);

    const output = resampleToMono(input, 32000);

    expect(output.length).toBe(4);
    expect(Array.from(output)).toEqual([0, 2, 4, 6]);
  });

  it('doubles the length when going from 8 kHz to 16 kHz', () => {
    const input = new Float32Array([0, 1, 2, 3]);

    const output = resampleToMono(input, 8000);

    expect(output.length).toBe(8);
    expect(Array.from(output)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3]);
  });

  it('interpolates linearly between neighbouring samples', () => {
    const input = new Float32Array([0, 10, 20]);

    const output = resampleToMono(input, 24000, 16000);

    expect(output.length).toBe(2);
    expect(output[0]).toBeCloseTo(0, 6);
    expect(output[1]).toBeCloseTo(15, 6);
  });

  it('keeps the last sample at the right edge instead of padding with silence', () => {
    const input = new Float32Array([0, 1, 2, 3]);

    const output = resampleToMono(input, 8000);

    expect(output[output.length - 1]).toBe(3);
  });

  it('keeps at least one sample for a very short input', () => {
    const output = resampleToMono(new Float32Array([0.75]), 48000);

    expect(output.length).toBe(1);
    expect(output[0]).toBeCloseTo(0.75, 6);
  });

  it('returns an empty track for empty input', () => {
    const output = resampleToMono(new Float32Array(0), 48000);

    expect(output.length).toBe(0);
  });

  it('rejects a non-positive sample rate', () => {
    expect(() => resampleToMono(new Float32Array([1]), 0)).toThrow(/sample rate/i);
  });
});

describe('audioBufferToMono16k (T4.1)', () => {
  it('downmixes and resamples a decoded buffer in one step', () => {
    const left = new Float32Array(4800);
    const right = new Float32Array(4800);
    for (let index = 0; index < left.length; index += 1) {
      left[index] = 1;
      right[index] = 0;
    }

    const buffer = {
      numberOfChannels: 2,
      sampleRate: 48000,
      length: 4800,
      getChannelData: (channel: number) => (channel === 0 ? left : right),
    };

    const mono = audioBufferToMono16k(buffer);

    expect(mono.length).toBe(1600);
    expect(mono[0]).toBeCloseTo(0.5, 6);
    expect(mono[mono.length - 1]).toBeCloseTo(0.5, 6);
  });
});

describe('decodeBlobToMono16k (T4.1)', () => {
  it('decodes a blob with the Web Audio API and returns mono 16 kHz samples', async () => {
    const decoded = new Float32Array(320);
    decoded.fill(0.5);
    const createContext = () => ({
      decodeAudioData: () =>
        Promise.resolve({
          numberOfChannels: 1,
          sampleRate: 32000,
          length: decoded.length,
          getChannelData: () => decoded,
        }),
    });

    const samples = await decodeBlobToMono16k(new Blob(['audio']), createContext);

    expect(samples).toBeInstanceOf(Float32Array);
    expect(samples.length).toBe(160);
    expect(samples[0]).toBeCloseTo(0.5, 6);
  });
});
