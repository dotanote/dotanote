'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** What the recognizer takes, and so what the renderer already holds. */
const SAMPLE_RATE = 16000;
const MAX_SECONDS = 10 * 60;
const MAX_SAMPLES = MAX_SECONDS * SAMPLE_RATE;

const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;
const EXTENSION = '.wav';

/** The ids of history entries are UUIDs; nothing that could leave the folder is accepted. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function assertId(id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new TypeError('Invalid recording id.');
  }
  return id;
}

/** The float samples of an ArrayBuffer or Float32Array, or a TypeError. */
function readSamples(input) {
  let samples = null;
  if (input instanceof Float32Array) {
    samples = input;
  } else if (input instanceof ArrayBuffer && input.byteLength % 4 === 0) {
    samples = new Float32Array(input);
  }

  if (samples === null) {
    throw new TypeError('The audio must be Float32 samples.');
  }
  if (samples.length === 0) {
    throw new RangeError('The audio is empty.');
  }
  if (samples.length > MAX_SAMPLES) {
    throw new RangeError(`The audio is longer than ${MAX_SECONDS / 60} minutes.`);
  }
  return samples;
}

/** 16-bit PCM mono wav of the samples. */
function encodeWav(samples) {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const wav = Buffer.alloc(HEADER_BYTES + dataBytes);

  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * BYTES_PER_SAMPLE, 28);
  wav.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);

  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    // A sample that is not a number would otherwise become a loud click.
    const clamped = Number.isNaN(value) ? 0 : Math.max(-1, Math.min(1, value));
    wav.writeInt16LE(clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), HEADER_BYTES + index * 2);
  }
  return wav;
}

/**
 * One wav file per history entry, named after the entry, in a folder only the
 * user can read.
 */
function createRecordings({ directory }) {
  function ensureDirectory() {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    // mkdir leaves an existing folder, and the umask can only narrow a new one.
    fs.chmodSync(directory, 0o700);
  }

  function filePath(id) {
    return path.join(directory, `${assertId(id)}${EXTENSION}`);
  }

  /** The size of a plain file, or null for anything else (a link, a folder, nothing). */
  function plainFileSize(file) {
    try {
      const info = fs.lstatSync(file);
      return info.isFile() ? info.size : null;
    } catch {
      return null;
    }
  }

  function save(id, input) {
    const file = filePath(id);
    const wav = encodeWav(readSamples(input));

    ensureDirectory();
    // Written beside the target and renamed, so a crash never leaves half a file under the id.
    const temporary = path.join(directory, `.${id}.tmp`);
    try {
      fs.writeFileSync(temporary, wav, { mode: 0o600 });
      fs.chmodSync(temporary, 0o600);
      fs.renameSync(temporary, file);
    } catch (failure) {
      fs.rmSync(temporary, { force: true });
      throw failure;
    }
    return file;
  }

  function exists(id) {
    return plainFileSize(filePath(id)) !== null;
  }

  function remove(id) {
    const file = filePath(id);
    if (plainFileSize(file) === null && !fs.existsSync(file)) {
      return false;
    }
    fs.rmSync(file, { force: true });
    return true;
  }

  /** The names in the folder; none when it does not exist yet. */
  function names() {
    try {
      return fs.readdirSync(directory);
    } catch {
      return [];
    }
  }

  function removeAll() {
    let removed = 0;

    for (const name of names()) {
      if (name.endsWith(EXTENSION) && ID_PATTERN.test(name.slice(0, -EXTENSION.length))) {
        fs.rmSync(path.join(directory, name), { force: true });
        removed += 1;
      } else if (name.endsWith('.tmp')) {
        fs.rmSync(path.join(directory, name), { force: true });
      }
    }
    return removed;
  }

  function list() {
    const found = [];
    for (const name of names()) {
      if (!name.endsWith(EXTENSION)) continue;
      const id = name.slice(0, -EXTENSION.length);
      if (!ID_PATTERN.test(id)) continue;
      const size = plainFileSize(path.join(directory, name));
      if (size === null || size < HEADER_BYTES) continue;
      const samples = (size - HEADER_BYTES) / BYTES_PER_SAMPLE;
      found.push({ id, durationMs: Math.round((samples / SAMPLE_RATE) * 1000) });
    }
    return found;
  }

  function read(id) {
    const file = filePath(id);
    if (plainFileSize(file) === null) {
      return null;
    }
    return fs.readFileSync(file);
  }

  return { save, path: filePath, remove, removeAll, exists, list, read };
}

/**
 * The IPC of the recordings. Only the app's own page may use it, and every
 * payload is checked here, whatever the preload already did.
 */
function registerRecordingHandlers({ ipcMain, recordings, channels, isTrustedUrl }) {
  const names = {
    save: channels?.saveRecording,
    list: channels?.listRecordings,
    read: channels?.readRecording,
    remove: channels?.removeRecording,
  };
  // A missing name would register `undefined` and crash the app at start.
  for (const [role, name] of Object.entries(names)) {
    if (typeof name !== 'string' || name === '') {
      throw new Error(`The ${role} recording channel is not defined.`);
    }
  }

  function handle(channel, work) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrustedUrl(event?.senderFrame?.url ?? '')) {
        throw new Error('Recordings are only available to the dotanote window.');
      }
      try {
        return await work(...args);
      } catch (error) {
        console.error('RECORDINGS_FAILED', error);
        throw new Error(error?.message ?? 'The audio could not be handled.', { cause: error });
      }
    });
  }

  handle(names.save, (payload) => {
    if (payload === null || typeof payload !== 'object') {
      throw new TypeError('The audio payload is missing.');
    }
    recordings.save(payload.id, payload.samples);
  });
  handle(names.list, () => recordings.list());
  handle(names.read, (id) => recordings.read(id));
  handle(names.remove, (id) => {
    recordings.remove(id);
  });
}

module.exports = {
  MAX_SAMPLES,
  SAMPLE_RATE,
  createRecordings,
  registerRecordingHandlers,
};
