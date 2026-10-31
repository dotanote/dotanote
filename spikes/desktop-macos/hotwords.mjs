#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  createRecognizer,
  transcribeSamples,
} = require('./transcription.cjs');
const sherpa = require('sherpa-onnx-node');

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WAV = path.join(ROOT, 'recordings', 'hotword-terms.wav');
const DEFAULT_HOTWORDS = path.join(ROOT, 'hotwords.txt');

function argumentValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

function uniqueWords(text) {
  return new Set(
    text
      .toLocaleLowerCase('es')
      .match(/[\p{L}\p{N}]+/gu) ?? [],
  );
}

function setDifference(left, right) {
  return [...left].filter((value) => !right.has(value));
}

function main() {
  const wavPath = path.resolve(argumentValue('--wav', DEFAULT_WAV));
  const hotwordsFile = path.resolve(
    argumentValue('--hotwords-file', DEFAULT_HOTWORDS),
  );
  const threads = Number.parseInt(argumentValue('--threads', '1'), 10);

  if (!fs.existsSync(wavPath)) {
    throw new Error(`Missing hotword test WAV: ${wavPath}`);
  }
  if (!fs.existsSync(hotwordsFile)) {
    throw new Error(`Missing hotwords file: ${hotwordsFile}`);
  }
  if (!Number.isInteger(threads) || threads < 1) {
    throw new Error('--threads must be a positive integer');
  }

  const plainRecognizer = createRecognizer({
    numThreads: threads,
    decodingMethod: 'modified_beam_search',
    hotwordsScore: 1.5,
    useBpeModeling: true,
  });
  const wave = sherpa.readWave(wavPath);

  const plain = transcribeSamples(wave.samples, wave.sampleRate, {
    recognizer: plainRecognizer,
  });

  const biasedRecognizer = createRecognizer({
    numThreads: threads,
    decodingMethod: 'modified_beam_search',
    hotwordsFile,
    hotwordsScore: 1.5,
    useBpeModeling: true,
  });

  const biased = transcribeSamples(wave.samples, wave.sampleRate, {
    recognizer: biasedRecognizer,
  });

  const plainWords = uniqueWords(plain.text);
  const biasedWords = uniqueWords(biased.text);
  const exactChanged = plain.text !== biased.text;
  const caseInsensitiveChanged = plain.text.toLocaleLowerCase('es') !==
    biased.text.toLocaleLowerCase('es');

  console.log('sherpa_onnx_node_version=' + require('sherpa-onnx-node/package.json').version);
  console.log(`wav=${path.relative(ROOT, wavPath)}`);
  console.log(`hotwords_file=${path.relative(ROOT, hotwordsFile)}`);
  console.log(`hotwords=${fs.readFileSync(hotwordsFile, 'utf8').trim().split(/\r?\n/).join('/')}`);
  console.log('decoding_method=modified_beam_search');
  console.log(`plain=${plain.text}`);
  console.log(`biased=${biased.text}`);
  console.log(`exact_changed=${exactChanged}`);
  console.log(`case_insensitive_changed=${caseInsensitiveChanged}`);
  console.log(
    `plain_only_words=${setDifference(plainWords, biasedWords).sort().join(',')}`,
  );
  console.log(
    `biased_only_words=${setDifference(biasedWords, plainWords).sort().join(',')}`,
  );
  console.log(
    'verdict=hotwords_supported=' +
      String(exactChanged) +
      '; case_insensitive_change=' +
      String(caseInsensitiveChanged),
  );
  console.log(
    'docs=https://k2-fsa.github.io/sherpa/onnx/hotwords/index.html',
  );
}

try {
  main();
} catch (error) {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
}
