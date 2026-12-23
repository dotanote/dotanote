/**
 * Runs the installed local models over the evaluation set and scores them.
 *
 *   node tools/benchmark/run.mjs [--models id,id] [--langs es,en,fr] [--limit N]
 *
 * The models load through the same adapter the app uses (`electron/recognizer.cjs`
 * and `electron/model-catalog.cjs`). Each model runs in its own child process:
 * that guarantees one model in memory at a time and gives every model its own
 * peak RSS, which `maxRSS` would otherwise carry over from the previous one.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { aggregateScores, scoreClip } from './score.mjs';
import { readWav } from './wav.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MANIFEST_PATH = join(ROOT, 'bench', 'data', 'fleurs-test', 'manifest.json');
const RESULTS_DIRECTORY = join(ROOT, 'bench', 'results');
const USER_DATA_PATH = join(homedir(), 'Library', 'Application Support', 'dotanote');
const WORST_CLIPS = 3;

const require = createRequire(import.meta.url);

function option(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? null : argv[index + 1];
}

function listOption(argv, name) {
  const value = option(argv, name);
  return value ? value.split(',').map((item) => item.trim()).filter(Boolean) : null;
}

function loadManifest(languages, limit) {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const selected = languages ? manifest.filter((clip) => languages.includes(clip.language)) : manifest;
  if (!limit) return selected;

  const perLanguage = new Map();
  return selected.filter((clip) => {
    const count = perLanguage.get(clip.language) ?? 0;
    perLanguage.set(clip.language, count + 1);
    return count < limit;
  });
}

/** The child process: loads one model, decodes every clip and prints one JSON line. */
async function runWorker(modelId, languages, limit) {
  const { getModelById } = require('../../electron/model-catalog.cjs');
  const { createRecognizer } = require('../../electron/recognizer.cjs');
  const { resolveModelDirectory } = require('../../electron/model-files.cjs');

  const model = getModelById(modelId);
  if (!model) throw new Error(`Unknown model: ${modelId}`);

  const directory = resolveModelDirectory({ userDataPath: USER_DATA_PATH, model });
  for (const file of model.files) {
    if (!existsSync(join(directory, file.name))) {
      throw new Error(`Model file missing: ${join(directory, file.name)}`);
    }
  }

  // Whisper, Canary and Nemotron fix the language when the recognizer is
  // created, as the app does with the language chosen in Settings; without it
  // Canary falls back to English and translates, and Nemotron to Spanish. So
  // each language gets its own recognizer. The transducers ignore the option.
  const takesLanguage = ['whisper', 'canary'].includes(model.recognizer.modelType)
    || Boolean(model.recognizer.streaming && 'language' in model.recognizer.streaming);

  const clips = loadManifest(languages, limit);
  const groups = new Map();
  for (const clip of clips) groups.set(clip.language, [...(groups.get(clip.language) ?? []), clip]);

  let loadSeconds = null;
  let rssAfterLoadMiB = null;
  const results = [];

  for (const [language, groupClips] of groups) {
    const loadStart = performance.now();
    const recognizer = createRecognizer(model, directory, { language });
    if (loadSeconds === null) {
      loadSeconds = (performance.now() - loadStart) / 1000;
      rssAfterLoadMiB = process.memoryUsage().rss / 1048576;
    }

    const decode = (samples) => {
      const start = performance.now();
      const transcript = recognizer.transcribe(samples);
      return { transcript, seconds: (performance.now() - start) / 1000 };
    };

    // The first decode pays one-time costs (allocations, thread pool); it is
    // run once untimed so it does not distort the first clip.
    decode(readWav(join(ROOT, groupClips[0].wav)).samples);

    for (const clip of groupClips) {
      try {
        const { samples, duration } = readWav(join(ROOT, clip.wav));
        const { transcript, seconds } = decode(samples);
        results.push({
          id: clip.id,
          language: clip.language,
          reference: clip.reference,
          transcript,
          duration,
          decodeSeconds: seconds,
          languageOption: takesLanguage ? clip.language : null,
          score: scoreClip(clip.reference, transcript),
        });
      } catch (error) {
        results.push({
          id: clip.id,
          language: clip.language,
          reference: clip.reference,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    recognizer.release();
  }

  process.stdout.write(
    `RESULT ${JSON.stringify({
      modelId,
      displayName: model.displayName,
      directory,
      languageOption: takesLanguage ? 'the clip language is passed to the recognizer' : 'not supported by the model, ignored',
      loadSeconds,
      rssAfterLoadMiB,
      peakRssMiB: (process.resourceUsage().maxRSS * 1024) / 1048576,
      clips: results,
    })}\n`
  );
}

function runModelInChild(modelId, languages, limit) {
  return new Promise((resolvePromise, reject) => {
    const args = [fileURLToPath(import.meta.url), '--worker', modelId];
    if (languages) args.push('--langs', languages.join(','));
    if (limit) args.push('--limit', String(limit));

    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const line = output.split('\n').find((candidate) => candidate.startsWith('RESULT '));
      if (code !== 0 || !line) {
        reject(new Error(`The worker for ${modelId} failed (exit ${code}).`));
        return;
      }
      resolvePromise(JSON.parse(line.slice('RESULT '.length)));
    });
  });
}

function summarize(modelRun) {
  const ok = modelRun.clips.filter((clip) => !clip.error);
  const byLanguage = {};

  for (const language of [...new Set(modelRun.clips.map((clip) => clip.language))]) {
    const clips = ok.filter((clip) => clip.language === language);
    const decodeSeconds = clips.reduce((sum, clip) => sum + clip.decodeSeconds, 0);
    const audioSeconds = clips.reduce((sum, clip) => sum + clip.duration, 0);
    byLanguage[language] = {
      clips: clips.length,
      failed: modelRun.clips.filter((clip) => clip.language === language && clip.error).length,
      ...aggregateScores(clips.map((clip) => clip.score)),
      meanDecodeSeconds: clips.length ? decodeSeconds / clips.length : 0,
      rtf: audioSeconds ? decodeSeconds / audioSeconds : 0,
    };
  }

  const decodeSeconds = ok.reduce((sum, clip) => sum + clip.decodeSeconds, 0);
  const audioSeconds = ok.reduce((sum, clip) => sum + clip.duration, 0);
  const overall = {
    clips: ok.length,
    failed: modelRun.clips.length - ok.length,
    ...aggregateScores(ok.map((clip) => clip.score)),
    meanDecodeSeconds: ok.length ? decodeSeconds / ok.length : 0,
    rtf: audioSeconds ? decodeSeconds / audioSeconds : 0,
  };

  const worst = [...ok].sort((left, right) => right.score.wer - left.score.wer).slice(0, WORST_CLIPS);
  return { byLanguage, overall, worst };
}

const percent = (value) => `${(value * 100).toFixed(1)}%`;
const fixed = (value, digits = 2) => value.toFixed(digits);
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');

function renderMarkdown(report) {
  const lines = [
    '# Dictation benchmark',
    '',
    `Dataset: ${report.dataset}`,
    `Run: ${report.startedAt} (${fixed(report.totalSeconds, 1)} s in total)`,
    `Clips per language: ${Object.entries(report.clipsPerLanguage).map(([language, count]) => `${language} ${count}`).join(', ')}`,
    '',
    '## Accuracy and speed',
    '',
    'WER and CER are pooled over the clips of the language (total edits over total reference length).',
    'RTF is decode time over audio time; below 1 is faster than real time.',
    '',
    '| Model | Language | Clips | WER | CER | Mean decode (s) | RTF |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const run of report.models) {
    for (const [language, row] of Object.entries(run.summary.byLanguage)) {
      lines.push(
        `| ${run.modelId} | ${language} | ${row.clips}${row.failed ? ` (+${row.failed} failed)` : ''} | ${percent(row.wer)} | ${percent(row.cer)} | ${fixed(row.meanDecodeSeconds)} | ${fixed(row.rtf, 3)} |`
      );
    }
    const all = run.summary.overall;
    lines.push(
      `| **${run.modelId}** | **all** | ${all.clips}${all.failed ? ` (+${all.failed} failed)` : ''} | **${percent(all.wer)}** | **${percent(all.cer)}** | **${fixed(all.meanDecodeSeconds)}** | **${fixed(all.rtf, 3)}** |`
    );
  }

  lines.push('', '## Load time and memory', '', '| Model | Load time (s) | RSS after load (MiB) | Peak RSS (MiB) | Language option |', '| --- | --- | --- | --- | --- |');
  for (const run of report.models) {
    lines.push(
      `| ${run.modelId} | ${fixed(run.loadSeconds)} | ${fixed(run.rssAfterLoadMiB, 0)} | ${fixed(run.peakRssMiB, 0)} | ${cell(run.languageOption)} |`
    );
  }

  lines.push('', `## Worst ${WORST_CLIPS} clips per model (by WER)`);
  for (const run of report.models) {
    lines.push('', `### ${run.modelId}`, '', '| Clip | WER | Reference | Hypothesis |', '| --- | --- | --- | --- |');
    for (const clip of run.summary.worst) {
      lines.push(`| ${clip.id} | ${percent(clip.score.wer)} | ${cell(clip.reference)} | ${cell(clip.transcript)} |`);
    }
  }

  const failures = report.models.flatMap((run) =>
    run.clips.filter((clip) => clip.error).map((clip) => `- ${run.modelId} ${clip.id}: ${clip.error}`)
  );
  lines.push('', '## Failed clips', '', ...(failures.length ? failures : ['None.']));

  return `${lines.join('\n')}\n`;
}

async function main() {
  const argv = process.argv.slice(2);
  const languages = listOption(argv, '--langs');
  const limitText = option(argv, '--limit');
  const limit = limitText ? Number(limitText) : null;

  const workerId = option(argv, '--worker');
  if (workerId) {
    await runWorker(workerId, languages, limit);
    return;
  }

  const { listModels } = require('../../electron/model-catalog.cjs');
  const requested = listOption(argv, '--models');
  const modelIds = requested ?? listModels().map((model) => model.id);

  const started = performance.now();
  const startedAt = new Date().toISOString();
  const models = [];

  for (const modelId of modelIds) {
    process.stderr.write(`Running ${modelId}\n`);
    const run = await runModelInChild(modelId, languages, limit);
    models.push({ ...run, summary: summarize(run) });
  }

  const manifest = loadManifest(languages, limit);
  const report = {
    startedAt,
    totalSeconds: (performance.now() - started) / 1000,
    dataset: 'Google FLEURS test split (es_419, en_us, fr_fr), first utterances in published order, CC-BY-4.0',
    clipsPerLanguage: Object.fromEntries(
      [...new Set(manifest.map((clip) => clip.language))].map((language) => [
        language,
        manifest.filter((clip) => clip.language === language).length,
      ])
    ),
    models,
  };

  const stamp = startedAt.replace(/[:.]/g, '-');
  mkdirSync(RESULTS_DIRECTORY, { recursive: true });
  const markdown = renderMarkdown(report);
  writeFileSync(join(RESULTS_DIRECTORY, `${stamp}.json`), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(RESULTS_DIRECTORY, `${stamp}.md`), markdown);
  process.stdout.write(markdown);
  process.stderr.write(`Saved bench/results/${stamp}.json and .md\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
