/**
 * Audio preparation for the on-device recognizer (task T4.1).
 *
 * The local Parakeet model only accepts 16 kHz mono `Float32` samples. The
 * renderer owns the decoding (it has the recording as a `Blob`) and sends the
 * prepared samples to the Electron main process over IPC.
 *
 * Everything in this module is pure: no Electron, no network, no state. That
 * keeps the resampler unit-testable and reusable by the future web engine
 * (task T4.2).
 */

/** Sample rate the local recognizer expects. */
export const TARGET_SAMPLE_RATE = 16000;

/**
 * Half width of the resampling filter, in samples of the target rate.
 *
 * The window is that wide, so the filter is the same for every pair of
 * sample rates. Sixteen samples give a transition band of about 2 kHz, which
 * keeps the speech band intact and drops everything above the target rate.
 */
const RESAMPLE_FILTER_HALF_WIDTH = 16;

/** Kaiser window parameter: about 80 dB of stopband attenuation. */
const RESAMPLE_KAISER_BETA = 8.6;

/** The modified Bessel function of the first kind, order zero. */
function besselI0(value: number): number {
  let sum = 1;
  let term = 1;
  const quarter = (value * value) / 4;

  for (let index = 1; index < 40; index += 1) {
    term *= quarter / (index * index);
    sum += term;
    if (term < sum * 1e-12) {
      break;
    }
  }

  return sum;
}

/** The Kaiser window, from 1 in the center to 0 at the edges. */
function kaiserWindow(position: number): number {
  if (position <= -1 || position >= 1) {
    return 0;
  }

  const argument = RESAMPLE_KAISER_BETA * Math.sqrt(1 - position * position);

  return besselI0(argument) / besselI0(RESAMPLE_KAISER_BETA);
}

/** The sinc function, normalized so that sinc(0) is 1. */
function sinc(value: number): number {
  if (value === 0) {
    return 1;
  }

  const angle = Math.PI * value;

  return Math.sin(angle) / angle;
}

/**
 * The part of `AudioBuffer` this module needs. Declaring it structurally
 * keeps the helpers testable without the Web Audio API.
 */
export interface DecodedAudioBuffer {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/** The part of `AudioContext` this module needs. */
export interface AudioContextLike {
  decodeAudioData(data: ArrayBuffer): Promise<DecodedAudioBuffer>;
  close?(): Promise<void>;
}

/**
 * Mixes every channel into one mono track by averaging them.
 *
 * Channels shorter than the longest one are treated as silence for the
 * missing samples, so a truncated channel never shifts the timeline.
 */
export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }

  let length = 0;
  for (const channel of channels) {
    length = Math.max(length, channel.length);
  }

  const mono = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    for (const channel of channels) {
      sum += channel[index] ?? 0;
    }
    mono[index] = sum / channels.length;
  }

  return mono;
}

/**
 * Resamples mono samples with a band-limited (windowed sinc) filter.
 *
 * The microphone of a laptop records at 48 kHz, so the 16 kHz the model
 * wants has to be built from a signal that carries audio up to 24 kHz. A
 * plain interpolation folds that audio back into the speech band, where it
 * sounds like noise and makes the recognizer miss words. The filter below
 * removes everything above the target rate before it resamples.
 *
 * The result is always a copy, so callers can hand it to native code without
 * sharing memory with the decoded buffer. The first and last filter widths
 * fade out, because the signal does not exist there.
 */
export function resampleToMono(
  samples: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number = TARGET_SAMPLE_RATE
): Float32Array {
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0) {
    throw new Error(`Invalid input sample rate: ${inputSampleRate}`);
  }
  if (!Number.isFinite(outputSampleRate) || outputSampleRate <= 0) {
    throw new Error(`Invalid output sample rate: ${outputSampleRate}`);
  }
  if (samples.length === 0) {
    return new Float32Array(0);
  }
  if (inputSampleRate === outputSampleRate) {
    return new Float32Array(samples);
  }

  const outputLength = Math.max(
    1,
    Math.round((samples.length * outputSampleRate) / inputSampleRate)
  );
  const output = new Float32Array(outputLength);

  // Input samples per output sample.
  const step = inputSampleRate / outputSampleRate;
  // Cutoff at the target rate, so nothing above it reaches the output.
  const bandwidth = Math.min(1, outputSampleRate / inputSampleRate);
  // Taps on each side of the center, in input samples.
  const halfTaps = Math.ceil(RESAMPLE_FILTER_HALF_WIDTH * step);

  for (let index = 0; index < outputLength; index += 1) {
    const center = index * step;
    const base = Math.floor(center);
    let sum = 0;
    let weightSum = 0;

    for (let tap = -halfTaps; tap <= halfTaps; tap += 1) {
      const position = base + tap;
      const distance = position - center;
      const window = kaiserWindow(distance / (RESAMPLE_FILTER_HALF_WIDTH * step));
      const weight = bandwidth * sinc(bandwidth * distance) * window;

      weightSum += weight;

      const sample = samples[position];
      if (sample === undefined) {
        continue;
      }

      sum += sample * weight;
    }

    // Dividing by the weight of the whole filter keeps the level of the
    // signal; the edges fade out, because half of the filter has no samples.
    output[index] = weightSum === 0 ? 0 : sum / weightSum;
  }

  return output;
}

/** Turns a decoded buffer into the mono 16 kHz samples the recognizer wants. */
export function audioBufferToMono16k(buffer: DecodedAudioBuffer): Float32Array {
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    channels.push(buffer.getChannelData(channel));
  }

  return resampleToMono(downmixToMono(channels), buffer.sampleRate, TARGET_SAMPLE_RATE);
}

function createDefaultAudioContext(): AudioContextLike {
  const scope = globalThis as typeof globalThis & {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const AudioContextClass = scope.AudioContext ?? scope.webkitAudioContext;

  if (!AudioContextClass) {
    throw new Error('The Web Audio API is not available in this environment.');
  }

  return new AudioContextClass();
}

/**
 * Decodes an audio `Blob` and returns mono 16 kHz samples.
 *
 * The audio context can be injected, which is how the tests exercise the
 * real downmix and resample path without a browser.
 */
export async function decodeBlobToMono16k(
  blob: Blob,
  createAudioContext?: () => AudioContextLike
): Promise<Float32Array> {
  const context = createAudioContext ? createAudioContext() : createDefaultAudioContext();

  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    return audioBufferToMono16k(buffer);
  } finally {
    await context.close?.();
  }
}
