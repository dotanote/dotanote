import { TARGET_SAMPLE_RATE } from './audio';

/**
 * The Whisper family only looks at about 30 seconds of audio, so a longer
 * file is sent in pieces; 25 seconds leaves room for the model's own padding.
 */
export const MAX_CHUNK_SECONDS = 25;

/** How far back from the end of a chunk the cut may move to find a pause. */
export const SEARCH_SECONDS = 4;

/** Loudness is measured over windows this long; a word is longer than that. */
const RMS_WINDOW_SECONDS = 0.02;

export interface ChunkOptions {
  sampleRate?: number;
  maxChunkSeconds?: number;
  searchSeconds?: number;
}

function windowRms(samples: Float32Array, start: number, end: number): number {
  let sum = 0;
  for (let index = start; index < end; index += 1) {
    sum += samples[index] * samples[index];
  }
  return Math.sqrt(sum / (end - start));
}

/**
 * Where to cut: the middle of the quietest window in the last `search`
 * samples before `limit`. On a tie the later window wins, which keeps the
 * chunks as long as they can be.
 */
function quietestCut(
  samples: Float32Array,
  start: number,
  limit: number,
  search: number,
  window: number
): number {
  const from = Math.max(start + 1, limit - search);
  let best = limit;
  let bestRms = Infinity;

  for (let begin = from; begin + window <= limit; begin += window) {
    const rms = windowRms(samples, begin, begin + window);
    if (rms <= bestRms) {
      bestRms = rms;
      best = begin + Math.floor(window / 2);
    }
  }

  return best;
}

/**
 * Splits samples into consecutive chunks of at most `maxChunkSeconds`.
 *
 * Each cut moves to the quietest point near the end of its chunk, so a word
 * is not cut in two. The chunks are views of the input: together they hold
 * every sample once, in order.
 */
export function splitAtQuietPoints(samples: Float32Array, options: ChunkOptions = {}): Float32Array[] {
  const sampleRate = options.sampleRate ?? TARGET_SAMPLE_RATE;
  const max = Math.max(1, Math.floor((options.maxChunkSeconds ?? MAX_CHUNK_SECONDS) * sampleRate));
  const window = Math.max(1, Math.round(RMS_WINDOW_SECONDS * sampleRate));
  // The cut must stay after the start of the chunk.
  const search = Math.min(Math.floor((options.searchSeconds ?? SEARCH_SECONDS) * sampleRate), max - 1);

  const chunks: Float32Array[] = [];
  let start = 0;

  while (samples.length - start > max) {
    const cut = quietestCut(samples, start, start + max, search, window);
    chunks.push(samples.subarray(start, cut));
    start = cut;
  }

  if (start < samples.length) {
    chunks.push(samples.subarray(start));
  }

  return chunks;
}
