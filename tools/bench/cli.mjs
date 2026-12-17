import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import process from 'node:process';

import { scoreClip } from '../benchmark/score.mjs';
import { EXIT, HELP_TEXT, UsageError, languageFromFileName, parseArgs } from './args.mjs';
import {
  buildConvertArgs,
  convertedPath,
  findFfmpeg,
  isPlainSpeechWav,
  probeWav,
} from './audio.mjs';
import { downloadModels } from './download.mjs';
import { ROOT, catalogModels, findInstalledDirectory, modelRoots, selectModels } from './models.mjs';
import { defaultRecordingName, recordMicrophone } from './record.mjs';
import { renderModelList, renderReport } from './table.mjs';
import { runModelInChild } from './runner.mjs';

/** Raised for an input that is missing or cannot be read as audio. */
class InputError extends Error {}

const SAMPLES_DIRECTORY = join(ROOT, 'samples');
const RESULTS_DIRECTORY = join(ROOT, 'bench', 'results');

/** The WAV files a run covers: the ones named, or every sample. */
function resolveInputFiles(files, samplesDirectory) {
  if (files.length > 0) {
    return files.map((file) => resolve(file));
  }

  const samples = existsSync(samplesDirectory)
    ? readdirSync(samplesDirectory)
        .filter((name) => name.toLowerCase().endsWith('.wav'))
        .sort()
        .map((name) => join(samplesDirectory, name))
    : [];
  if (samples.length === 0) {
    throw new InputError(`No WAV files given and none found in ${samplesDirectory}.`);
  }
  return samples;
}

/** The reference text next to a WAV (same name, .txt), or null. */
function readReference(wavPath) {
  const textPath = wavPath.slice(0, wavPath.length - extname(wavPath).length) + '.txt';
  try {
    return readFileSync(textPath, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/**
 * Makes sure every input is a 16 kHz mono WAV the models can read.
 *
 * Anything else is converted by ffmpeg into the scratch folder, so the
 * original is never touched.
 */
function prepareInputs(paths, scratchDirectory, language) {
  return paths.map((path, index) => {
    let isFile;
    try {
      accessSync(path, constants.R_OK);
      isFile = statSync(path).isFile();
    } catch {
      throw new InputError(`Cannot read ${path}: file missing or not readable.`);
    }
    if (!isFile) throw new InputError(`Cannot read ${path}: not a file.`);

    let format = null;
    try {
      format = probeWav(path);
    } catch {
      throw new InputError(`Cannot read ${path}: file missing or not readable.`);
    }

    let wavPath = path;
    if (!isPlainSpeechWav(format)) {
      wavPath = convertedPath(scratchDirectory, index);
      const converted = spawnSync(findFfmpeg(), buildConvertArgs(path, wavPath), { encoding: 'utf8' });
      if (converted.error || converted.status !== 0) {
        const detail = (converted.stderr || converted.error?.message || '').trim().split('\n').pop();
        throw new InputError(`Cannot convert ${path} with ffmpeg${detail ? `: ${detail}` : '.'}`);
      }
    }

    return {
      id: String(index),
      file: basename(path),
      path,
      wavPath,
      language: language ?? languageFromFileName(path),
      reference: readReference(path),
    };
  });
}

function modelSupportsLanguage(model, language) {
  return language === 'auto' || model.languages.includes(language);
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/**
 * Runs the bench.
 *
 * Everything that touches the outside (the model folders, the worker
 * process, the microphone, the output streams) can be replaced through
 * `deps`, so the exit codes are testable without a model or a microphone.
 */
export async function runBench(argv, deps = {}) {
  const {
    stdout = (text) => process.stdout.write(text),
    stderr = (text) => process.stderr.write(text),
    roots = modelRoots(),
    samplesDirectory = SAMPLES_DIRECTORY,
    resultsDirectory = RESULTS_DIRECTORY,
    runModel = runModelInChild,
    record = recordMicrophone,
    download = downloadModels,
    saveResults = true,
  } = deps;
  const log = (line) => stderr(`${line}\n`);

  try {
    const options = parseArgs(argv);
    return await execute(options, {
      stdout,
      log,
      roots,
      samplesDirectory,
      resultsDirectory,
      runModel,
      record,
      download,
      saveResults,
    });
  } catch (error) {
    if (error instanceof UsageError) {
      log(`bench: ${error.message}`);
      return EXIT.USAGE;
    }
    if (error instanceof InputError) {
      log(`bench: ${error.message}`);
      return EXIT.INPUT;
    }
    log(`bench: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.TRANSCRIPTION;
  }
}

async function execute(options, context) {
  const { stdout, log, roots } = context;

  if (options.help) {
    stdout(HELP_TEXT);
    return EXIT.OK;
  }

  const catalog = catalogModels();
  const installedOf = (model) => findInstalledDirectory(model, roots);

  if (options.list) {
    const entries = catalog.map((model) => ({
      id: model.id,
      installed: Boolean(installedOf(model)),
      directory: installedOf(model),
      totalBytes: model.totalBytes,
      languages: [...model.languages],
    }));
    stdout(options.json ? `${JSON.stringify(entries, null, 2)}\n` : renderModelList(entries));
    return EXIT.OK;
  }

  let requested = null;
  if (options.models !== null) {
    const selection = selectModels(options.models, catalog);
    if (selection.unknown.length > 0) {
      throw new UsageError(
        `Unknown model: ${selection.unknown.join(', ')}. Run "bench --list" for the ids.`
      );
    }
    requested = selection.models;
  }

  if (options.download !== null) {
    const selection = selectModels(options.download, catalog);
    if (selection.unknown.length > 0) {
      throw new UsageError(
        `Unknown model: ${selection.unknown.join(', ')}. Run "bench --list" for the ids.`
      );
    }
    const outcomes = await context.download(selection.models, { log, roots });
    const failed = outcomes.filter((outcome) => outcome.status === 'failed');
    for (const outcome of failed) {
      log(`bench: skipped ${outcome.id} after 3 failed downloads: ${outcome.error}`);
    }
    if (failed.length > 0) return EXIT.INPUT;
    if (options.files.length === 0 && !options.record) return EXIT.OK;
  }

  let files = options.files;
  if (options.record) {
    if (!options.seconds && !process.stdin.isTTY) {
      throw new UsageError('--record needs --seconds when the input is not a terminal.');
    }
    mkdirSync(context.samplesDirectory, { recursive: true });
    const destination = join(context.samplesDirectory, `${options.name ?? defaultRecordingName()}.wav`);
    try {
      await context.record({ destination, seconds: options.seconds, log });
    } catch (error) {
      log(`bench: ${error instanceof Error ? error.message : String(error)}`);
      return EXIT.RECORDING;
    }
    log(`Saved ${destination}`);
    files = [destination];
  }

  const inputPaths = resolveInputFiles(files, context.samplesDirectory);
  const scratch = mkdtempSync(join(tmpdir(), 'dotanote-bench-'));
  try {
    const inputs = prepareInputs(inputPaths, scratch, options.lang);

    const candidates = requested ?? catalog;
    const installed = [];
    for (const model of candidates) {
      const directory = installedOf(model);
      if (directory) installed.push({ model, directory });
      else log(`skipped ${model.id}: not installed (bench --download ${model.id})`);
    }
    if (installed.length === 0) {
      throw new InputError('No installed model to run. Download one with "bench --download <id|all>".');
    }

    const startedAt = new Date().toISOString();
    const results = [];
    const unsupported = [];

    for (const { model, directory } of installed) {
      const jobs = inputs.filter((input) => {
        const supported = modelSupportsLanguage(model, input.language);
        if (!supported) {
          unsupported.push({ model: model.id, file: input.file, language: input.language });
          log(`skipped ${model.id} on ${input.file}: no ${input.language} support`);
        }
        return supported;
      });
      if (jobs.length === 0) continue;

      log(`running ${model.id} on ${jobs.length} file(s)`);
      let run;
      try {
        run = await context.runModel({
          modelId: model.id,
          directory,
          jobs: jobs.map((job) => ({ id: job.id, wavPath: job.wavPath, language: job.language })),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const job of jobs) {
          results.push(failedRow(model, job, message));
        }
        continue;
      }

      for (const job of jobs) {
        const outcome = run.results.find((candidate) => candidate.id === job.id);
        results.push(toRow(model, job, outcome, run.peakRssMiB, run.loadSeconds));
      }
    }

    results.sort(
      (left, right) =>
        left.file.localeCompare(right.file) ||
        catalog.findIndex((model) => model.id === left.model) -
          catalog.findIndex((model) => model.id === right.model)
    );

    const report = { startedAt, results, unsupported };
    if (context.saveResults) {
      mkdirSync(context.resultsDirectory, { recursive: true });
      const name = `bench-${stamp()}.json`;
      writeFileSync(join(context.resultsDirectory, name), `${JSON.stringify(report, null, 2)}\n`);
      log(`saved bench/results/${name}`);
    }

    if (options.json) {
      stdout(`${JSON.stringify(report, null, 2)}\n`);
    } else if (results.length > 0) {
      stdout(renderReport(results));
    } else {
      log('bench: nothing ran: no installed model supports the language of the files.');
    }

    return results.some((row) => row.error) ? EXIT.TRANSCRIPTION : EXIT.OK;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function failedRow(model, job, message) {
  return {
    file: job.file,
    model: model.id,
    language: job.language,
    audioSeconds: null,
    processSeconds: null,
    rtf: null,
    peakRamMiB: null,
    wer: null,
    transcript: null,
    reference: job.reference,
    error: message,
  };
}

function toRow(model, job, outcome, peakRssMiB, loadSeconds) {
  if (!outcome || outcome.error) {
    return failedRow(model, job, outcome?.error ?? 'The worker returned no result for this file.');
  }

  return {
    file: job.file,
    model: model.id,
    language: job.language,
    audioSeconds: outcome.audioSeconds,
    processSeconds: outcome.processSeconds,
    rtf: outcome.audioSeconds > 0 ? outcome.processSeconds / outcome.audioSeconds : 0,
    peakRamMiB: peakRssMiB,
    loadSeconds,
    wer: job.reference === null ? null : scoreClip(job.reference, outcome.transcript).wer,
    transcript: outcome.transcript,
    reference: job.reference,
    error: null,
  };
}
