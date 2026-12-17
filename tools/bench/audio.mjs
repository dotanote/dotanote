import { Buffer } from 'node:buffer';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

const FFMPEG_CANDIDATES = ['/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/bin/ffmpeg'];

/** Path of ffmpeg: a known install location, else whatever the PATH resolves. */
export function findFfmpeg(exists = existsSync) {
  return FFMPEG_CANDIDATES.find((candidate) => exists(candidate)) ?? 'ffmpeg';
}

/**
 * The format of a WAV file from its header, or null when it is not a WAV.
 *
 * Only the first kilobytes are read: the `fmt ` chunk sits before the audio.
 */
export function probeWav(filePath) {
  const descriptor = openSync(filePath, 'r');
  try {
    const bytes = Buffer.alloc(4096);
    const length = readSync(descriptor, bytes, 0, bytes.length, 0);
    if (length < 12 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
      return null;
    }

    let offset = 12;
    while (offset + 8 <= length) {
      const id = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 24 <= length) {
        return {
          audioFormat: bytes.readUInt16LE(offset + 8),
          channels: bytes.readUInt16LE(offset + 10),
          sampleRate: bytes.readUInt32LE(offset + 12),
          bitsPerSample: bytes.readUInt16LE(offset + 22),
        };
      }
      offset += 8 + size + (size % 2);
    }
    return null;
  } finally {
    closeSync(descriptor);
  }
}

/** True when the file can go to the models as it is. */
export function isPlainSpeechWav(format) {
  return Boolean(
    format &&
      format.audioFormat === 1 &&
      format.channels === 1 &&
      format.sampleRate === 16000 &&
      format.bitsPerSample === 16
  );
}

/** ffmpeg arguments that turn any audio file into 16 kHz mono 16-bit WAV. */
export function buildConvertArgs(inputPath, outputPath) {
  return ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outputPath];
}

/**
 * ffmpeg arguments that record the default microphone as 16 kHz mono WAV.
 *
 * `:default` is the avfoundation spelling for "no video, default audio input".
 */
export function buildRecordArgs(outputPath, seconds = null) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'avfoundation',
    '-i',
    ':default',
    ...(seconds ? ['-t', String(seconds)] : []),
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'pcm_s16le',
    outputPath,
  ];
}

/** Where a converted copy of a file goes inside the scratch folder. */
export function convertedPath(scratchDirectory, index) {
  return join(scratchDirectory, `input-${index}.wav`);
}
