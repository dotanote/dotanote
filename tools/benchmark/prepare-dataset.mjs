/**
 * Builds the evaluation set: the first utterances of the FLEURS test split in
 * Spanish, English and French.
 *
 * The downloaded data is untrusted. Nothing from it is executed: the archives
 * are only unpacked for the exact member names taken from the transcript
 * table (and those names are validated), and ffmpeg is the only program that
 * reads the audio.
 *
 *   node tools/benchmark/prepare-dataset.mjs [--count 20]
 */

import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { promisify } from 'node:util';

import { readWav } from './wav.mjs';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATASET_DIRECTORY = join(ROOT, 'bench', 'data', 'fleurs-test');
const BASE_URL = 'https://huggingface.co/datasets/google/fleurs/resolve/main/data';
const SAMPLE_RATE = 16000;

const LICENSE = 'CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/), Google FLEURS';

/** The FLEURS configuration of each language the benchmark scores. */
const LANGUAGES = [
  { language: 'es', config: 'es_419' },
  { language: 'en', config: 'en_us' },
  { language: 'fr', config: 'fr_fr' },
];

const SAFE_AUDIO_NAME = /^\d+\.wav$/;

function parseCount(argv) {
  const index = argv.indexOf('--count');
  const count = index === -1 ? 20 : Number(argv[index + 1]);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('--count needs a positive integer.');
  }
  return count;
}

async function download(url, destination) {
  const response = await globalThis.fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }
  writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
}

/**
 * The first rows of a FLEURS transcript table, in the published order.
 *
 * Columns: id, file name, raw transcription, normalized transcription,
 * phonemes, sample count, gender.
 */
function readRows(tsvPath, count) {
  return readFileSync(tsvPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(0, count)
    .map((line) => {
      const columns = line.split('\t');
      const fileName = columns[1];
      if (!SAFE_AUDIO_NAME.test(fileName)) {
        throw new Error(`Unexpected audio file name in the table: ${fileName}`);
      }
      return { fileName, transcription: columns[2], samples: Number(columns[5]) };
    });
}

/** Streams the archive and unpacks only the named members into `directory`. */
function extractMembers(archiveUrl, directory, members) {
  return new Promise((resolvePromise, reject) => {
    const curl = spawn('curl', ['-sSL', '--fail', archiveUrl], { stdio: ['ignore', 'pipe', 'inherit'] });
    const tar = spawn('tar', ['-xzf', '-', '-C', directory, ...members], {
      stdio: ['pipe', 'inherit', 'inherit'],
    });

    curl.stdout.pipe(tar.stdin);
    let pending = 2;
    let failure = null;

    function settle(label, code) {
      if (code !== 0 && !failure) failure = new Error(`${label} exited with code ${code}`);
      pending -= 1;
      if (pending === 0) failure ? reject(failure) : resolvePromise();
    }

    curl.on('close', (code) => settle('curl', code));
    tar.on('close', (code) => settle('tar', code));
    curl.on('error', reject);
    tar.on('error', reject);
  });
}

async function convertToWav(input, output) {
  await execFileAsync('ffmpeg', [
    '-nostdin', '-y', '-loglevel', 'error',
    '-i', input,
    '-ar', String(SAMPLE_RATE), '-ac', '1', '-c:a', 'pcm_s16le',
    output,
  ]);
}

async function main() {
  const count = parseCount(process.argv.slice(2));
  const directories = ['tsv', 'raw', 'wav'].map((name) => join(DATASET_DIRECTORY, name));
  for (const directory of directories) mkdirSync(directory, { recursive: true });
  const [tsvDirectory, rawDirectory, wavDirectory] = directories;

  const manifest = [];

  for (const { language, config } of LANGUAGES) {
    const tsvPath = join(tsvDirectory, `${config}.tsv`);
    const tsvUrl = `${BASE_URL}/${config}/test.tsv`;
    if (!existsSync(tsvPath)) await download(tsvUrl, tsvPath);

    const rows = readRows(tsvPath, count);
    const rawLanguageDirectory = join(rawDirectory, config);
    mkdirSync(rawLanguageDirectory, { recursive: true });

    const archiveUrl = `${BASE_URL}/${config}/audio/test.tar.gz`;
    process.stdout.write(`${config}: unpacking ${rows.length} clips from the test archive\n`);
    await extractMembers(
      archiveUrl,
      rawLanguageDirectory,
      rows.map((row) => `test/${row.fileName}`)
    );

    for (const [index, row] of rows.entries()) {
      const id = `${language}-${String(index + 1).padStart(2, '0')}`;
      const wavPath = join(wavDirectory, `${id}.wav`);
      await convertToWav(join(rawLanguageDirectory, 'test', row.fileName), wavPath);

      const { duration } = readWav(wavPath);

      manifest.push({
        id,
        language,
        wav: wavPath.slice(ROOT.length + 1),
        reference: row.transcription,
        duration: Number(duration.toFixed(3)),
        source: `${archiveUrl}#test/${row.fileName} (row ${index + 1} of ${tsvUrl})`,
        license: LICENSE,
      });
    }
  }

  writeFileSync(join(DATASET_DIRECTORY, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  process.stdout.write(`manifest.json written with ${manifest.length} clips\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
