'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { getDefaultModel } = require('./model-catalog.cjs');

/**
 * The model the app runs today.
 *
 * The catalog holds its download source, its folder name and its runtime
 * files, so nothing here repeats a value that the catalog already knows.
 */
const DEFAULT_MODEL = getDefaultModel();

/** Official release of the on-device Parakeet model. */
const MODEL_ARCHIVE_URL = DEFAULT_MODEL.source.url;

/** Folder the archive expands into, and the folder we look for on disk. */
const MODEL_DIRECTORY_NAME = DEFAULT_MODEL.directoryName;

/** Files the recognizer needs, with the size and the digest of each one. */
const REQUIRED_MODEL_FILES = DEFAULT_MODEL.files.map((file) => ({
  name: file.name,
  bytes: file.bytes,
  sha256: file.sha256,
}));

/**
 * File that records the last successful verification of a model.
 *
 * It lives inside the folder of the model, so every installed model carries
 * its own proof and the models stay independent from each other.
 */
const VERIFICATION_MARKER_NAME = '.dotanote-verification.json';

/**
 * Reads the size and the modification time of a file.
 *
 * Injectable so the verification can be unit-tested without touching disk.
 */
function defaultStatFile(filePath) {
  try {
    const stats = fs.statSync(filePath);
    return stats.isFile() ? { bytes: stats.size, mtimeMs: Math.round(stats.mtimeMs) } : null;
  } catch {
    return null;
  }
}

/**
 * The SHA-256 of a file.
 *
 * The file is read in chunks: hashing 650 MB in one piece would need as much
 * memory as the model itself.
 */
function defaultHashFile(filePath) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);

  return new Promise((resolve, reject) => {
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Where a model lives.
 *
 * The models sit side by side in the userData folder, one folder each. The
 * developer override points the app at an already downloaded model.
 */
function resolveModelDirectory({ userDataPath, envOverride, model = DEFAULT_MODEL }) {
  const override = typeof envOverride === 'string' ? envOverride.trim() : '';
  if (override) {
    return path.resolve(override);
  }

  return path.join(userDataPath, 'models', model.directoryName);
}

/** The verification marker of a model folder, or null when there is none. */
function readVerificationMarker(directory, model) {
  try {
    const raw = fs.readFileSync(path.join(directory, VERIFICATION_MARKER_NAME), 'utf8');
    const marker = JSON.parse(raw);

    if (marker?.modelId !== model.id || !Array.isArray(marker.files)) {
      return null;
    }

    return marker;
  } catch {
    return null;
  }
}

/** Records the digests of the verified files so the next start can trust them. */
function writeVerificationMarker(directory, model, files) {
  const marker = {
    modelId: model.id,
    verifiedAt: new Date().toISOString(),
    files: files.map((file) => ({
      name: file.name,
      bytes: file.bytes,
      mtimeMs: file.mtimeMs,
      sha256: file.sha256,
    })),
  };

  fs.writeFileSync(
    path.join(directory, VERIFICATION_MARKER_NAME),
    `${JSON.stringify(marker, null, 2)}\n`
  );

  return marker;
}

/**
 * Verifies the runtime files of a model against the catalog.
 *
 * Every file must have the expected size and digest. The marker of the
 * folder short-circuits the hashing when the files have not changed since
 * the last verification, because hashing 650 MB costs seconds.
 *
 * The marker only compares the size and the modification time, so a file
 * that was replaced by another one of the same size and with the same
 * modification time is not detected. That is accepted: the marker sits in
 * the same folder the user can write to, so it is not a stronger proof than
 * the files themselves.
 */
async function verifyModelDirectory(directory, model, options = {}) {
  const { statFile = defaultStatFile, hashFile = defaultHashFile, onHash } = options;
  const marker = readVerificationMarker(directory, model);

  const files = [];
  const missing = [];
  let hashed = 0;
  let remembered = 0;

  for (const spec of model.files) {
    const filePath = path.join(directory, spec.name);
    const stats = statFile(filePath);

    if (!stats) {
      missing.push({ name: spec.name, reason: 'missing' });
      continue;
    }
    if (stats.bytes !== spec.bytes) {
      missing.push({ name: spec.name, reason: 'size-mismatch' });
      continue;
    }

    const known = marker?.files.find((file) => file.name === spec.name);
    if (
      known &&
      known.bytes === stats.bytes &&
      known.mtimeMs === stats.mtimeMs &&
      known.sha256 === spec.sha256
    ) {
      files.push({
        name: spec.name,
        bytes: stats.bytes,
        mtimeMs: stats.mtimeMs,
        sha256: spec.sha256,
      });
      remembered += 1;
      continue;
    }

    onHash?.(spec.name);
    const sha256 = await hashFile(filePath);
    hashed += 1;

    if (sha256 !== spec.sha256) {
      missing.push({ name: spec.name, reason: 'hash-mismatch' });
      continue;
    }

    files.push({ name: spec.name, bytes: stats.bytes, mtimeMs: stats.mtimeMs, sha256 });
  }

  return {
    ok: missing.length === 0,
    directory,
    modelId: model.id,
    files,
    missing,
    markerUsed: hashed === 0 && remembered === model.files.length,
    hashed,
  };
}

/**
 * Verifies a model folder and records the result in its marker.
 *
 * The marker lets the next start trust the files without hashing them again.
 */
async function verifyAndMarkModelDirectory(directory, model, options = {}) {
  const verification = await verifyModelDirectory(directory, model, options);

  if (verification.ok && verification.hashed > 0) {
    writeVerificationMarker(directory, model, verification.files);
  }

  return verification;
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

/** The names of the files that did not pass the verification. */
function describeMissing(missing) {
  return missing.map((file) => `${file.name} (${file.reason})`).join(', ');
}

module.exports = {
  MODEL_ARCHIVE_URL,
  MODEL_DIRECTORY_NAME,
  REQUIRED_MODEL_FILES,
  VERIFICATION_MARKER_NAME,
  computeDownloadProgress,
  defaultHashFile,
  defaultStatFile,
  describeMissing,
  readVerificationMarker,
  resolveModelDirectory,
  verifyAndMarkModelDirectory,
  verifyModelDirectory,
  writeVerificationMarker,
};
