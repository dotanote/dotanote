import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

import { buildRecordArgs, findFfmpeg } from './audio.mjs';

/** A WAV header alone is 44 bytes; anything this small holds no audio. */
const MIN_RECORDING_BYTES = 1000;

/** A name that sorts by time and carries no language prefix. */
export function defaultRecordingName(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  return `rec-${stamp}`;
}

/**
 * Records the default microphone into `destination`.
 *
 * The audio goes to a scratch file first so a failed recording never
 * replaces a sample that was already there. Pressing Enter sends `q` to
 * ffmpeg, which closes the WAV properly; `seconds` stops it by itself.
 * Rejects with one line when the microphone cannot be read.
 */
export function recordMicrophone({ destination, seconds, input = process.stdin, log }) {
  return new Promise((resolve, reject) => {
    const scratch = mkdtempSync(join(tmpdir(), 'dotanote-bench-'));
    const temporary = join(scratch, 'recording.wav');
    const cleanup = () => rmSync(scratch, { recursive: true, force: true });

    const fail = (message) => {
      cleanup();
      reject(new Error(message));
    };

    let child;
    try {
      child = spawn(findFfmpeg(), buildRecordArgs(temporary, seconds), {
        stdio: ['pipe', 'ignore', 'pipe'],
      });
    } catch (error) {
      fail(`Could not start ffmpeg: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    let errorOutput = '';
    child.stderr.on('data', (chunk) => {
      errorOutput = (errorOutput + chunk).slice(-600);
    });
    child.stdin.on('error', () => {});

    const stop = () => child.stdin.write('q');
    if (input.isTTY) {
      input.setRawMode?.(false);
      input.once('data', stop);
    }
    const earlyStop = input.isTTY ? ' (Enter stops it earlier)' : '';
    log(seconds ? `Recording for ${seconds} s${earlyStop}...` : 'Recording... press Enter to stop.');

    child.on('error', (error) => fail(`Could not start ffmpeg: ${error.message}`));
    child.on('close', (code) => {
      input.removeListener('data', stop);
      input.pause?.();

      const size = existsSync(temporary) ? statSync(temporary).size : 0;
      if (code !== 0 || size < MIN_RECORDING_BYTES) {
        const detail = errorOutput.trim().split('\n').pop();
        fail(
          `Recording failed${detail ? `: ${detail}` : ''}. ` +
            'Check that the terminal has microphone access (System Settings > Privacy & Security > Microphone).'
        );
        return;
      }

      try {
        renameSync(temporary, destination);
      } catch {
        // The scratch folder can sit on another volume, where rename fails.
        copyFileSync(temporary, destination);
      }
      cleanup();
      resolve(destination);
    });
  });
}
