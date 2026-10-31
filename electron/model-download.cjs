'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const { MODEL_ARCHIVE_URL, MODEL_DIRECTORY_NAME, computeDownloadProgress } = require('./model-files.cjs');

const execFileAsync = promisify(execFile);

/** Name of the archive inside the download folder. */
const ARCHIVE_FILE_NAME = `${MODEL_DIRECTORY_NAME}.tar.bz2`;

/** macOS ships bsdtar, which reads bzip2 archives with `-j`. */
const TAR_CANDIDATES = ['/usr/bin/tar', 'tar'];

/**
 * Downloads the model archive, reporting progress while it arrives.
 *
 * The GitHub release answers with a redirect to the asset storage, which
 * `fetch` follows automatically.
 */
async function downloadArchive({ url = MODEL_ARCHIVE_URL, destination, onProgress }) {
  const response = await fetch(url, { redirect: 'follow' });

  if (!response.ok || !response.body) {
    throw new Error(`Model download failed with HTTP ${response.status}.`);
  }

  const totalBytes = Number(response.headers.get('content-length') ?? 0);
  const source = Readable.fromWeb(response.body);
  let downloadedBytes = 0;

  source.on('data', (chunk) => {
    downloadedBytes += chunk.length;
    onProgress?.(computeDownloadProgress(downloadedBytes, totalBytes));
  });

  await pipeline(source, fs.createWriteStream(destination));

  return computeDownloadProgress(downloadedBytes, totalBytes);
}

/** Extracts the archive into `targetDirectory` with the system `tar`. */
async function extractArchive({ archivePath, targetDirectory }) {
  fs.mkdirSync(targetDirectory, { recursive: true });

  let lastError;
  for (const tarCommand of TAR_CANDIDATES) {
    try {
      await execFileAsync(tarCommand, ['-xjf', archivePath, '-C', targetDirectory]);
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(`Could not extract the model archive: ${lastError?.message ?? 'tar failed'}.`);
}

/**
 * Downloads and extracts the model into `modelsDirectory`.
 *
 * The archive expands into a folder named after the model, so the caller
 * only has to point at the parent folder.
 */
async function downloadAndExtractModel({
  modelsDirectory,
  url = MODEL_ARCHIVE_URL,
  onProgress,
  onExtracting,
}) {
  fs.mkdirSync(modelsDirectory, { recursive: true });

  const archivePath = path.join(modelsDirectory, ARCHIVE_FILE_NAME);
  const extractedDirectory = path.join(modelsDirectory, MODEL_DIRECTORY_NAME);

  try {
    await downloadArchive({ url, destination: archivePath, onProgress });
    onExtracting?.();
    await extractArchive({ archivePath, targetDirectory: modelsDirectory });
  } finally {
    // The archive is ~487 MB; keep only the extracted model.
    fs.rmSync(archivePath, { force: true });
  }

  return extractedDirectory;
}

module.exports = {
  ARCHIVE_FILE_NAME,
  downloadAndExtractModel,
  downloadArchive,
  extractArchive,
};
