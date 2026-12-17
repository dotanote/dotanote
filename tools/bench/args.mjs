import { basename } from 'node:path';

export const EXIT = Object.freeze({
  OK: 0,
  USAGE: 2,
  INPUT: 3,
  TRANSCRIPTION: 4,
  RECORDING: 5,
});

export const LANGUAGES = ['es', 'en', 'ca', 'auto'];

/** Raised for a command line the bench refuses; the message is shown as is. */
export class UsageError extends Error {}

const VALUE_OPTIONS = new Set(['--models', '--lang', '--seconds', '--name', '--download']);
const FLAG_OPTIONS = new Set(['--help', '-h', '--list', '--json', '--record']);
const SAMPLE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Parses the command line.
 *
 * Nothing is read from disk here: the result only says what was asked, and a
 * `UsageError` is thrown for anything that cannot be a valid request.
 */
export function parseArgs(argv) {
  const parsed = {
    help: false,
    list: false,
    json: false,
    record: false,
    models: null,
    lang: null,
    seconds: null,
    name: null,
    download: null,
    files: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (!token.startsWith('-') || token === '-') {
      parsed.files.push(token);
      continue;
    }

    const equals = token.indexOf('=');
    const flag = equals === -1 ? token : token.slice(0, equals);

    if (FLAG_OPTIONS.has(flag) && equals === -1) {
      if (flag === '-h' || flag === '--help') parsed.help = true;
      else parsed[flag.slice(2)] = true;
      continue;
    }

    if (!VALUE_OPTIONS.has(flag)) {
      throw new UsageError(`Unknown option ${token}. Run "bench --help".`);
    }

    let value;
    if (equals === -1) {
      index += 1;
      value = argv[index];
      if (value === undefined || value.startsWith('--')) {
        throw new UsageError(`Option ${flag} needs a value.`);
      }
    } else {
      value = token.slice(equals + 1);
      if (value === '') throw new UsageError(`Option ${flag} needs a value.`);
    }
    parsed[flag.slice(2)] = value;
  }

  return validate(parsed);
}

function validate(parsed) {
  if (parsed.lang !== null && !LANGUAGES.includes(parsed.lang)) {
    throw new UsageError(`Unknown language "${parsed.lang}". Use ${LANGUAGES.join(', ')}.`);
  }

  if (parsed.seconds !== null) {
    const seconds = Number(parsed.seconds);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 600) {
      throw new UsageError(`--seconds must be a number between 1 and 600, not "${parsed.seconds}".`);
    }
    parsed.seconds = seconds;
  }

  if (!parsed.record && (parsed.seconds !== null || parsed.name !== null)) {
    throw new UsageError('--seconds and --name only work together with --record.');
  }

  if (parsed.record && parsed.files.length > 0) {
    throw new UsageError('--record cannot be combined with WAV files.');
  }

  if (parsed.name !== null && !SAMPLE_NAME_PATTERN.test(parsed.name)) {
    throw new UsageError(
      `--name "${parsed.name}" is not a plain file name (letters, digits, dot, dash, underscore).`
    );
  }

  return parsed;
}

/**
 * The language a sample is spoken in, taken from the file name prefix
 * (`es-01.wav`, `en_mine.wav`), or `auto` when the name says nothing.
 */
export function languageFromFileName(filePath) {
  const match = /^(es|en|ca)[-_]/i.exec(basename(filePath));
  return match ? match[1].toLowerCase() : 'auto';
}

export const HELP_TEXT = `Usage: bench [options] [file.wav ...]

Transcribes WAV files with every installed local model and prints a table
with time, real-time factor, peak memory and word error rate.
Without files it uses every samples/*.wav. A file with the same name and a
.txt extension is the reference text for the word error rate.

Options:
  --models id,id     Models to run (default: every installed model).
                     An unambiguous id prefix works: whisper-small.
  --lang es|en|ca|auto
                     Language of every file. Default: the file name prefix
                     (es-, en-, ca-), else auto.
  --list             List the models: installed, size and languages.
  --json             Print machine-readable JSON instead of the table.
  --download id,id|all
                     Download missing models into models/ (SHA-256 checked).
  --record           Record the default microphone into samples/<name>.wav
                     (stop with Enter or --seconds), then run the bench on it.
  --seconds N        With --record: stop after N seconds.
  --name NAME        With --record: file name without extension
                     (for example es-mine, which also sets the language).
  -h, --help         Show this help.

A row is marked "slow" when the real-time factor is above 0.5, which is
too slow for dictation on a CPU.

Exit codes:
  0  ok
  2  bad arguments or usage
  3  no installed model, or an input file is missing or unreadable
     (also: a requested model could not be downloaded)
  4  at least one transcription failed
  5  recording failed
`;
