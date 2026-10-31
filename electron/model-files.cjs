'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Official release of the on-device Parakeet model (task T5.3). */
const MODEL_ARCHIVE_URL =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' +
  'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2';

/** Folder the archive expands into, and the folder we look for on disk. */
const MODEL_DIRECTORY_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

/**
 * Files the recognizer needs, with the smallest plausible size for each one.
 *
 * The encoder is ~622 MiB and the decoder ~11 MiB in the official archive, so
 * a much smaller file means a truncated or wrong download.
 */
const REQUIRED_MODEL_FILES = [
  { name: 'encoder.int8.onnx', minBytes: 100 * 1024 * 1024 },
  { name: 'decoder.int8.onnx', minBytes: 1024 * 1024 },
  { name: 'joiner.int8.onnx', minBytes: 1024 * 1024 },
  { name: 'tokens.txt', minBytes: 10 * 1024 },
];

/**
 * Reads a file size, or returns null when the file is not there.
 * Injectable so the verification can be unit-tested without touching disk.
 */
function defaultStatFile(filePath) {
  try {
    const stats = fs.statSync(filePath);
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}

/**
 * Where the model lives.
 *
 * `DOTANOTE_MODEL_DIR` points the desktop app at an already downloaded model
 * (the spike keeps one in the repository); otherwise the model belongs to the
 * Electron userData folder.
 */
function resolveModelDirectory({ userDataPath, envOverride }) {
  const override = typeof envOverride === 'string' ? envOverride.trim() : '';
  if (override) {
    return path.resolve(override);
  }

  return path.join(userDataPath, 'models', MODEL_DIRECTORY_NAME);
}

/** Checks that every required model file exists and looks complete. */
function verifyModelDirectory(directory, statFile = defaultStatFile) {
  const files = [];
  const missing = [];

  for (const spec of REQUIRED_MODEL_FILES) {
    const bytes = statFile(path.join(directory, spec.name));

    if (bytes === null || bytes === undefined) {
      missing.push({ name: spec.name, reason: 'missing' });
      continue;
    }
    if (bytes < spec.minBytes) {
      missing.push({ name: spec.name, reason: 'too-small' });
      continue;
    }

    files.push({ name: spec.name, bytes });
  }

  return { ok: missing.length === 0, directory, files, missing };
}

/**
 * Turns downloaded bytes into a progress report.
 *
 * The total size is not always known (the server may answer without a
 * `Content-Length` header), in which case the percentage stays unknown.
 */
function computeDownloadProgress(downloadedBytes, totalBytes) {
  const downloaded = Number.isFinite(downloadedBytes) && downloadedBytes > 0 ? downloadedBytes : 0;
  const total = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;
  const ratio = total > 0 ? Math.min(1, downloaded / total) : 0;
  const percent = total > 0 ? Math.round(ratio * 100) : null;

  return { downloadedBytes: downloaded, totalBytes: total, ratio, percent };
}

module.exports = {
  MODEL_ARCHIVE_URL,
  MODEL_DIRECTORY_NAME,
  REQUIRED_MODEL_FILES,
  computeDownloadProgress,
  defaultStatFile,
  resolveModelDirectory,
  verifyModelDirectory,
};
