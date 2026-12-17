import { spawn } from 'node:child_process';
import process from 'node:process';
import { join } from 'node:path';

import { ROOT } from './models.mjs';

const WORKER_PATH = join(ROOT, 'tools', 'bench', 'worker.mjs');
const STDERR_TAIL_BYTES = 600;

/**
 * Runs one model over the jobs in its own process.
 *
 * Resolves with the worker's result, or rejects with one line that says why
 * the whole model failed (it did not load, or the process died).
 */
export function runModelInChild({ modelId, directory, jobs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let errorOutput = '';

    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      errorOutput = (errorOutput + chunk).slice(-STDERR_TAIL_BYTES);
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const line = output.split('\n').find((candidate) => candidate.startsWith('RESULT '));
      if (code !== 0 || !line) {
        const lastLine = errorOutput.trim().split('\n').pop() ?? '';
        const reason = signal ? `killed by ${signal}` : `exit ${code}`;
        reject(new Error(`The worker for ${modelId} failed (${reason})${lastLine ? `: ${lastLine}` : '.'}`));
        return;
      }
      resolve(JSON.parse(line.slice('RESULT '.length)));
    });

    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ modelId, directory, jobs }));
  });
}
