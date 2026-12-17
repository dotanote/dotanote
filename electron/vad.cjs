'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SAMPLE_RATE = 16000;
const WINDOW_SIZE = 512;

/** Silence kept between two speech segments, so words do not run together. */
const SEGMENT_GAP_SECONDS = 0.15;

/**
 * The Silero voice activity model of the sherpa-onnx project, pinned by size
 * and SHA-256 like every model of the catalog.
 */
const VAD_MODEL = Object.freeze({
  name: 'silero_vad.onnx',
  directoryName: 'silero-vad',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
  bytes: 643854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
});

const VAD_MISSING_NOTE =
  'The voice detection model is not installed, so silence is not trimmed. It downloads when you turn voice detection on.';

function vadModelPath(userDataPath) {
  return path.join(userDataPath, 'models', VAD_MODEL.directoryName, VAD_MODEL.name);
}

/** True when the file is there with the pinned size; the digest is checked on download. */
function isVadModelInstalled(userDataPath, statFile = fs.statSync) {
  try {
    return statFile(vadModelPath(userDataPath)).size === VAD_MODEL.bytes;
  } catch {
    return false;
  }
}

/**
 * Downloads the model and keeps it only when its digest matches the pin.
 *
 * The file is written beside its final name and renamed, so a failed or
 * tampered download never leaves a file that looks installed.
 */
async function downloadVadModel({
  userDataPath,
  download,
  hashFile,
  fileSystem = fs,
}) {
  const destination = vadModelPath(userDataPath);
  const partial = `${destination}.part`;

  try {
    fileSystem.mkdirSync(path.dirname(destination), { recursive: true });
    await download({ url: VAD_MODEL.url, destination: partial });

    const digest = await hashFile(partial);
    if (digest !== VAD_MODEL.sha256) {
      fileSystem.unlinkSync(partial);
      return { ok: false, error: 'The voice detection download did not match its checksum.' };
    }

    fileSystem.renameSync(partial, destination);
    return { ok: true };
  } catch (error) {
    try {
      fileSystem.unlinkSync(partial);
    } catch {
      // Nothing was written.
    }
    return { ok: false, error: error?.message ?? 'The voice detection model could not be downloaded.' };
  }
}

/**
 * Keeps the speech and drops the silence of a recording.
 *
 * `detector` is a sherpa-onnx `Vad`: it is fed fixed windows and hands back
 * the finished speech segments. `speech` is false when none was found, which
 * the caller uses to skip the transcription and the paste.
 */
function trimSilence(samples, detector, { sampleRate = SAMPLE_RATE } = {}) {
  const segments = [];

  function collect() {
    while (!detector.isEmpty()) {
      segments.push(detector.front(false).samples);
      detector.pop();
    }
  }

  for (let offset = 0; offset + WINDOW_SIZE <= samples.length; offset += WINDOW_SIZE) {
    detector.acceptWaveform(samples.subarray(offset, offset + WINDOW_SIZE));
    collect();
  }
  detector.flush();
  collect();

  if (segments.length === 0) {
    return { samples: new Float32Array(0), speech: false };
  }

  const gap = Math.round(sampleRate * SEGMENT_GAP_SECONDS);
  const total = segments.reduce((sum, segment) => sum + segment.length, 0) + gap * (segments.length - 1);
  const trimmed = new Float32Array(total);

  let position = 0;
  segments.forEach((segment, index) => {
    if (index > 0) position += gap;
    trimmed.set(segment, position);
    position += segment.length;
  });

  return { samples: trimmed, speech: true };
}

function createSherpaDetector(modelPath, sherpa) {
  return new sherpa.Vad(
    {
      sileroVad: {
        model: modelPath,
        threshold: 0.5,
        minSilenceDuration: 0.5,
        minSpeechDuration: 0.25,
        windowSize: WINDOW_SIZE,
        maxSpeechDuration: 30,
      },
      sampleRate: SAMPLE_RATE,
      debug: false,
      numThreads: 1,
    },
    60
  );
}

/**
 * Voice detection over a recording, with the model looked up on every use so
 * a download that finishes later is picked up without a restart.
 *
 * Without the model the recording passes through untouched and `available`
 * is false, so the caller can tell the user why nothing was trimmed.
 */
function createVadService({ getUserDataPath, sherpa, isInstalled = isVadModelInstalled, createDetector }) {
  const build = createDetector ?? ((modelPath) => createSherpaDetector(modelPath, sherpa));

  return {
    isAvailable: () => isInstalled(getUserDataPath()),

    process(samples) {
      if (!isInstalled(getUserDataPath())) {
        return { samples, speech: true, available: false };
      }

      const detector = build(vadModelPath(getUserDataPath()));
      return { ...trimSilence(samples, detector), available: true };
    },
  };
}

module.exports = {
  SEGMENT_GAP_SECONDS,
  VAD_MISSING_NOTE,
  VAD_MODEL,
  createVadService,
  downloadVadModel,
  isVadModelInstalled,
  trimSilence,
  vadModelPath,
};
