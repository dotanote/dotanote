'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const {
  VERIFICATION_MARKER_NAME,
  computeDownloadProgress,
  defaultHashFile,
  describeMissing,
  verifyAndMarkModelDirectory,
} = require('./model-files.cjs');

const execFileAsync = promisify(execFile);

/** macOS ships bsdtar, which reads bzip2 archives with `-j`. */
const TAR_CANDIDATES = ['/usr/bin/tar', 'tar'];

/**
 * Downloads a file, reporting the progress while it arrives.
 *
 * The GitHub release answers with a redirect to the asset storage, which
 * `fetch` follows automatically.
 */
async function downloadToFile({ url, destination, onProgress, fetchFn = fetch }) {
  const response = await fetchFn(url, { redirect: 'follow' });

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
 * Downloads the archive of a model and unpacks it.
 *
 * The archive expands into a folder named after the model, so the caller only
 * has to point at the parent folder. The digest is checked before the
 * extraction: a wrong archive never reaches the disk of the model.
 */
async function downloadAndExtractArchive({
  model,
  modelsDirectory,
  url,
  onProgress,
  onExtracting,
  fetchFn,
  hashFile,
}) {
  const archivePath = path.join(modelsDirectory, `${model.directoryName}.tar.bz2`);
  fs.mkdirSync(modelsDirectory, { recursive: true });

  try {
    await downloadToFile({ url, destination: archivePath, onProgress, fetchFn });

    // The digest only holds for the official archive; a developer override
    // can point at anything.
    if (model.source.sha256 && isOfficialArchive(model, url)) {
      const digest = await hashFile(archivePath);
      if (digest !== model.source.sha256) {
        throw new Error('The model archive does not match the expected digest.');
      }
    }

    onExtracting?.();
    await extractArchive({ archivePath, targetDirectory: modelsDirectory });
  } finally {
    // The archive is ~487 MB; keep only the extracted model.
    fs.rmSync(archivePath, { force: true });
  }
}

/** True when the archive comes from the source the catalog pinned. */
function isOfficialArchive(model, url) {
  return !url || url === model.source.url;
}

/**
 * Downloads the files of a model that has no archive, one by one.
 *
 * The models that are converted by the community are published file by file,
 * each one pinned to the same revision.
 */
async function downloadModelFiles({ model, targetDirectory, onProgress, fetchFn }) {
  fs.mkdirSync(targetDirectory, { recursive: true });

  let downloadedBytes = 0;
  for (const file of model.files) {
    if (!file.url) {
      throw new Error(`The catalog has no download URL for ${file.name}.`);
    }

    const progress = await downloadToFile({
      url: file.url,
      destination: path.join(targetDirectory, file.name),
      fetchFn,
    });

    downloadedBytes += progress.downloadedBytes;
    onProgress?.(computeDownloadProgress(downloadedBytes, model.totalBytes));
  }
}

/**
 * True when a directory sits inside another one.
 *
 * The comparison is relative: two absolute paths that look different can
 * still point at the same place.
 */
function isInsideDirectory(parentDirectory, childDirectory) {
  const relative = path.relative(path.resolve(parentDirectory), path.resolve(childDirectory));

  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Rejects the names that would write outside the folder of the model.
 *
 * The catalog is trusted, but a name with a separator or a parent reference
 * would put the model files somewhere else.
 */
function assertSafeNames(model) {
  const names = [model.directoryName, ...model.files.map((file) => file.name)];

  for (const name of names) {
    if (typeof name !== 'string' || name.length === 0) {
      throw new Error('The catalog has a model file without a name.');
    }
    if (name.includes('/') || name.includes('\\') || name.includes('..')) {
      throw new Error(`The catalog has an unsafe file name: ${name}.`);
    }
  }
}

/**
 * Removes what a failed installation left behind.
 *
 * Only the folder of this model is touched: the other models live side by
 * side and must survive the failure of one of them. A folder that was
 * already there is kept, because the failure may be transient; only the
 * files that do not match the catalog are removed from it.
 */
function removeFailedInstallation({
  modelsDirectory,
  targetDirectory,
  verification,
  folderExistedBefore,
}) {
  if (!isInsideDirectory(modelsDirectory, targetDirectory)) {
    return;
  }

  if (!folderExistedBefore) {
    // Everything in the folder was written by this install.
    fs.rmSync(targetDirectory, { recursive: true, force: true });
    return;
  }

  if (verification) {
    for (const file of verification.missing) {
      fs.rmSync(path.join(targetDirectory, file.name), { force: true });
    }
    fs.rmSync(path.join(targetDirectory, VERIFICATION_MARKER_NAME), { force: true });
  }
}

/**
 * Installs a model: downloads it, unpacks it and verifies every runtime file
 * against the catalog.
 *
 * A file that does not match is removed, so the next attempt starts from a
 * clean folder instead of a half-written model.
 */
async function installModel({
  model,
  modelsDirectory,
  url,
  onProgress,
  onExtracting,
  onVerifying,
  fetchFn = fetch,
  hashFile = defaultHashFile,
  verifyDirectory = verifyAndMarkModelDirectory,
}) {
  const targetDirectory = path.join(modelsDirectory, model.directoryName);
  const folderExistedBefore = fs.existsSync(targetDirectory);
  let verification = null;

  try {
    assertSafeNames(model);

    if (model.source.type === 'files') {
      await downloadModelFiles({ model, targetDirectory, onProgress, fetchFn });
    } else {
      await downloadAndExtractArchive({
        model,
        modelsDirectory,
        url: url ?? model.source.url,
        onProgress,
        onExtracting,
        fetchFn,
        hashFile,
      });
    }

    onVerifying?.();

    verification = await verifyDirectory(targetDirectory, model);
    if (!verification.ok) {
      throw new Error(
        `The downloaded model does not match the catalog: ${describeMissing(verification.missing)}.`
      );
    }

    return verification;
  } catch (error) {
    removeFailedInstallation({
      modelsDirectory,
      targetDirectory,
      verification,
      folderExistedBefore,
    });
    throw error;
  }
}

module.exports = {
  downloadAndExtractArchive,
  downloadModelFiles,
  downloadToFile,
  extractArchive,
  installModel,
};
