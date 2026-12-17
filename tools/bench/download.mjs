import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

import { findInstalledDirectory, modelRoots } from './models.mjs';

const require = createRequire(import.meta.url);
const { installModel } = require('../../electron/model-download.cjs');

const MAX_ATTEMPTS = 3;
const PROGRESS_STEP_PERCENT = 10;

const mebibytes = (bytes) => `${(bytes / 1048576).toFixed(0)} MiB`;

/**
 * Downloads the models that are not installed yet into the first model root.
 *
 * Each model is tried three times; one that keeps failing is reported and
 * skipped so the others still download. The download goes through the app's
 * installer, so every file is checked against the catalog SHA-256 and a bad
 * file is removed.
 */
export async function downloadModels(models, { log, roots = modelRoots(), install = installModel }) {
  const target = roots[0];
  mkdirSync(target, { recursive: true });

  const outcomes = [];
  for (const model of models) {
    if (findInstalledDirectory(model, roots)) {
      log(`${model.id}: already installed`);
      outcomes.push({ id: model.id, status: 'present' });
      continue;
    }

    let lastError = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      log(`${model.id}: downloading ${mebibytes(model.totalBytes)} (attempt ${attempt} of ${MAX_ATTEMPTS})`);
      let reported = -1;
      try {
        await install({
          model,
          modelsDirectory: target,
          onProgress: ({ percent }) => {
            if (percent !== null && percent >= reported + PROGRESS_STEP_PERCENT) {
              reported = percent - (percent % PROGRESS_STEP_PERCENT);
              log(`${model.id}: ${percent}%`);
            }
          },
          onVerifying: () => log(`${model.id}: verifying SHA-256`),
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        log(`${model.id}: attempt ${attempt} failed: ${lastError}`);
      }
    }

    outcomes.push(
      lastError
        ? { id: model.id, status: 'failed', error: lastError }
        : { id: model.id, status: 'downloaded' }
    );
    if (!lastError) log(`${model.id}: installed and verified`);
  }

  return outcomes;
}
