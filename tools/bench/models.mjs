import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { listModels } = require('../../electron/model-catalog.cjs');

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const ROOT_OVERRIDE_VARIABLE = 'DOTANOTE_BENCH_MODEL_ROOTS';

/**
 * The folders that hold models, in lookup order.
 *
 * The repository folder comes first and is the only one the bench writes to;
 * the app's own folder is read only, so a model installed by the app is
 * reused instead of downloaded twice. The environment variable replaces both,
 * which lets tests and CI point the bench at a scratch folder.
 */
export function modelRoots(environment = process.env) {
  const override = environment[ROOT_OVERRIDE_VARIABLE];
  if (override) {
    return override.split(delimiter).filter(Boolean).map((entry) => resolve(entry));
  }

  return [
    join(ROOT, 'models'),
    join(homedir(), 'Library', 'Application Support', 'dotanote', 'models'),
  ];
}

/** The catalog entries of the models the bench can run. */
export function catalogModels() {
  return listModels();
}

/**
 * The folder where every runtime file of the model is present with the
 * catalog size, or null.
 *
 * Only sizes are compared: hashing 1 GB on every run would dominate the
 * bench. Downloads are verified against the SHA-256 when they are made.
 */
export function findInstalledDirectory(model, roots = modelRoots()) {
  for (const root of roots) {
    const directory = join(root, model.directoryName);
    const complete = model.files.every((file) => {
      const path = join(directory, file.name);
      return existsSync(path) && statSync(path).size === file.bytes;
    });
    if (complete) {
      return directory;
    }
  }
  return null;
}

/**
 * Turns `id,id` or `all` into catalog models.
 *
 * An id may be shortened to a prefix as long as it is unambiguous, so
 * `whisper-small` finds `whisper-small-int8`.
 */
export function selectModels(specification, models = catalogModels()) {
  if (specification === 'all') {
    return { models: [...models], unknown: [] };
  }

  const selected = [];
  const unknown = [];
  for (const requested of specification.split(',').map((item) => item.trim()).filter(Boolean)) {
    const exact = models.find((model) => model.id === requested);
    const byPrefix = models.filter((model) => model.id.startsWith(requested));
    const match = exact ?? (byPrefix.length === 1 ? byPrefix[0] : null);

    if (!match) {
      unknown.push(requested);
    } else if (!selected.includes(match)) {
      selected.push(match);
    }
  }

  return { models: selected, unknown };
}
