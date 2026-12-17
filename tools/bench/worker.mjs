/**
 * The child process of the bench: loads one model, decodes the jobs it is
 * given on stdin and prints one `RESULT <json>` line.
 *
 * It runs alone so that one model is in memory and its peak RSS is its own.
 */

import { createRequire } from 'node:module';
import process from 'node:process';
import { performance } from 'node:perf_hooks';

import { readWav } from '../benchmark/wav.mjs';

const require = createRequire(import.meta.url);

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  const { modelId, directory, jobs } = JSON.parse(await readStdin());
  const { getModelById } = require('../../electron/model-catalog.cjs');
  const { createRecognizer } = require('../../electron/recognizer.cjs');

  const model = getModelById(modelId);
  if (!model) throw new Error(`Unknown model: ${modelId}`);

  // Whisper and Canary take the language when they are created, so the jobs
  // are grouped by language and each group gets its own recognizer.
  const groups = new Map();
  for (const job of jobs) {
    groups.set(job.language, [...(groups.get(job.language) ?? []), job]);
  }

  const results = [];
  let loadSeconds = 0;

  for (const [language, groupJobs] of groups) {
    let recognizer;
    try {
      const loadStart = performance.now();
      recognizer = createRecognizer(model, directory, { language });
      loadSeconds += (performance.now() - loadStart) / 1000;
    } catch (error) {
      for (const job of groupJobs) results.push({ id: job.id, error: errorMessage(error) });
      continue;
    }

    // The first decode pays one-time costs (allocations, thread pool), so it
    // runs once untimed and does not distort the first file.
    let warmedUp = false;
    for (const job of groupJobs) {
      try {
        const { samples, duration } = readWav(job.wavPath);
        if (!warmedUp) {
          recognizer.transcribe(samples);
          warmedUp = true;
        }
        const start = performance.now();
        const transcript = recognizer.transcribe(samples);
        const processSeconds = (performance.now() - start) / 1000;
        results.push({ id: job.id, transcript, audioSeconds: duration, processSeconds });
      } catch (error) {
        results.push({ id: job.id, error: errorMessage(error) });
      }
    }
    recognizer.release();
  }

  process.stdout.write(
    `RESULT ${JSON.stringify({
      modelId,
      loadSeconds,
      peakRssMiB: (process.resourceUsage().maxRSS * 1024) / 1048576,
      results,
    })}\n`
  );
}

main().catch((error) => {
  process.stderr.write(`${errorMessage(error)}\n`);
  process.exitCode = 1;
});
