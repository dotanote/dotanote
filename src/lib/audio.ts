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
 * Resamples mono samples with linear interpolation.
 *
 * The right edge reuses the last sample instead of padding with silence, and
 * the result is always a copy, so callers can hand it to native code without
 * sharing memory with the decoded buffer.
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
  const ratio = inputSampleRate / outputSampleRate;

  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio;
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1);
    const fraction = position - leftIndex;
    const left = samples[leftIndex] ?? 0;
    const right = samples[rightIndex] ?? left;
    output[index] = left + (right - left) * fraction;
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
