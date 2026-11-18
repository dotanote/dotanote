/**
 * Level-based voice detection (Audio → Voice Detection Sensitivity).
 *
 * While recording, the loudest input level is tracked; a recording whose
 * level never crossed the threshold holds no speech and is not sent to any
 * engine. Silero VAD in the main process can later replace this gate.
 */

/**
 * The RMS level (0..1) a recording must reach to count as speech.
 *
 * Sensitivity 100 accepts almost anything above silence (0.002, about
 * -54 dBFS); 50 needs about -37 dBFS; 0 needs about -26 dBFS. Normal speech
 * sits between -30 and -10 dBFS.
 */
export function speechThreshold(sensitivity: number): number {
  const clamped = Math.min(100, Math.max(0, sensitivity));
  return 0.002 + 0.05 * ((100 - clamped) / 100) ** 2;
}

/** Root mean square of a block of samples. */
export function rmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}
