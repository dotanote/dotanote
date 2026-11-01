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

/**
 * Amplitude of a signal at one frequency, in cycles per second.
 *
 * A single-bin discrete Fourier transform, used by the tests to check that a
 * resampled signal keeps the speech band and drops what is above it.
 */
function amplitudeAt(
  samples: Float32Array,
  frequency: number,
  sampleRate: number
): number {
  let real = 0;
  let imaginary = 0;

  for (let index = 0; index < samples.length; index += 1) {
    const angle = (2 * Math.PI * frequency * index) / sampleRate;
    real += samples[index] * Math.cos(angle);
    imaginary += samples[index] * Math.sin(angle);
  }

  return (2 * Math.hypot(real, imaginary)) / samples.length;
}

/** A sine wave at the given frequency and sample rate. */
function sine(frequency: number, seconds: number, sampleRate: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * sampleRate));

  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.sin((2 * Math.PI * frequency * index) / sampleRate);
  }

  return samples;
}

/** Adds two signals of the same length. */
function mix(first: Float32Array, second: Float32Array): Float32Array {
  const mixed = new Float32Array(first.length);

  for (let index = 0; index < first.length; index += 1) {
    mixed[index] = first[index] + second[index];
  }

  return mixed;
}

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
  });

  it('doubles the length when going from 8 kHz to 16 kHz', () => {
    const input = new Float32Array([0, 1, 2, 3]);

    const output = resampleToMono(input, 8000);

    expect(output.length).toBe(8);
  });

  it('keeps a constant signal at the same level', () => {
    const input = new Float32Array(4800).fill(0.5);

    const output = resampleToMono(input, 48000);

    expect(output.length).toBe(1600);
    for (let index = 100; index < output.length - 100; index += 1) {
      expect(output[index]).toBeCloseTo(0.5, 3);
    }
  });

  it('keeps a tone inside the speech band with the same frequency and level', () => {
    const input = sine(1000, 1, 48000);

    const output = resampleToMono(input, 48000);

    expect(output.length).toBe(16000);
    expect(amplitudeAt(output, 1000, 16000)).toBeCloseTo(1, 2);
  });

  it('does not fold the audio above the target rate back into the speech band', () => {
    // 20 kHz sampled at 48 kHz is above the 8 kHz of a 16 kHz signal. A
    // resampler that does not filter it first folds it down to 4 kHz, where
    // it is heard as noise and confuses the recognizer.
    const input = mix(sine(1000, 1, 48000), sine(20000, 1, 48000));

    const output = resampleToMono(input, 48000);

    expect(amplitudeAt(output, 4000, 16000)).toBeLessThan(0.01);
    expect(amplitudeAt(output, 1000, 16000)).toBeCloseTo(1, 2);
  });

  it('fades the edges, because the signal does not exist there', () => {
    const input = new Float32Array(4800).fill(0.5);

    const output = resampleToMono(input, 48000);

    expect(Math.abs(output[0])).toBeLessThan(0.5);
    expect(output[800]).toBeCloseTo(0.5, 3);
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
    // The filter fades the edges, so the level is checked in the middle.
    expect(mono[800]).toBeCloseTo(0.5, 6);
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
    expect(samples[80]).toBeCloseTo(0.5, 6);
  });
});
