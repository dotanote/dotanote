import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import * as audioModule from '../../tools/bench/audio.mjs';
import * as recordModule from '../../tools/bench/record.mjs';
import * as modelsModule from '../../tools/bench/models.mjs';

interface Audio {
  buildRecordArgs(output: string, seconds?: number | null): string[];
  buildConvertArgs(input: string, output: string): string[];
  isPlainSpeechWav(format: unknown): boolean;
}

interface Models {
  selectModels(
    specification: string,
    models?: { id: string }[]
  ): { models: { id: string }[]; unknown: string[] };
  modelRoots(environment?: Record<string, string>): string[];
  ROOT: string;
}

const audio = audioModule as unknown as Audio;
const record = recordModule as unknown as { defaultRecordingName(now?: Date): string };
const models = modelsModule as unknown as Models;

describe('recording arguments', () => {
  it('records the default microphone as 16 kHz mono WAV', () => {
    expect(audio.buildRecordArgs('/tmp/out.wav')).toEqual([
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'avfoundation', '-i', ':default',
      '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
      '/tmp/out.wav',
    ]);
  });

  it('stops by itself when seconds are given', () => {
    const args = audio.buildRecordArgs('/tmp/out.wav', 7.5);

    expect(args.slice(args.indexOf('-t'), args.indexOf('-t') + 2)).toEqual(['-t', '7.5']);
    expect(args.indexOf('-t')).toBeLessThan(args.indexOf('-ac'));
    expect(args.at(-1)).toBe('/tmp/out.wav');
  });

  it('builds a conversion to 16 kHz mono 16-bit PCM', () => {
    const args = audio.buildConvertArgs('in.mp3', 'out.wav');

    expect(args).toEqual(
      expect.arrayContaining(['-i', 'in.mp3', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le'])
    );
    expect(args.at(-1)).toBe('out.wav');
  });

  it('names an unnamed recording by time, without a language prefix', () => {
    expect(record.defaultRecordingName(new Date('2026-12-17T11:05:09.123Z'))).toBe('rec-20261217-110509');
  });

  it('accepts only 16 kHz mono 16-bit PCM as it is', () => {
    const good = { audioFormat: 1, channels: 1, sampleRate: 16000, bitsPerSample: 16 };

    expect(audio.isPlainSpeechWav(good)).toBe(true);
    expect(audio.isPlainSpeechWav({ ...good, channels: 2 })).toBe(false);
    expect(audio.isPlainSpeechWav({ ...good, sampleRate: 44100 })).toBe(false);
    expect(audio.isPlainSpeechWav({ ...good, bitsPerSample: 24 })).toBe(false);
    expect(audio.isPlainSpeechWav({ ...good, audioFormat: 3 })).toBe(false);
    expect(audio.isPlainSpeechWav(null)).toBe(false);
  });
});

describe('model selection', () => {
  const catalog = [{ id: 'whisper-small-int8' }, { id: 'whisper-medium-int8' }, { id: 'canary-int8' }];

  it('takes every model for "all"', () => {
    expect(models.selectModels('all', catalog).models).toHaveLength(3);
  });

  it('matches an exact id or an unambiguous prefix', () => {
    expect(models.selectModels('whisper-small,canary', catalog).models.map((entry) => entry.id)).toEqual([
      'whisper-small-int8',
      'canary-int8',
    ]);
  });

  it('reports an ambiguous or unknown id instead of guessing', () => {
    expect(models.selectModels('whisper', catalog)).toEqual({ models: [], unknown: ['whisper'] });
    expect(models.selectModels('nope', catalog).unknown).toEqual(['nope']);
  });

  it('does not repeat a model named twice', () => {
    expect(models.selectModels('canary,canary-int8', catalog).models).toHaveLength(1);
  });

  it('looks in the repository first and the app folder second, read only', () => {
    const roots = models.modelRoots({});

    expect(roots).toEqual([
      join(models.ROOT, 'models'),
      join(homedir(), 'Library', 'Application Support', 'dotanote', 'models'),
    ]);
  });

  it('lets the environment replace both folders', () => {
    expect(models.modelRoots({ DOTANOTE_BENCH_MODEL_ROOTS: '/tmp/a:/tmp/b' })).toEqual(['/tmp/a', '/tmp/b']);
  });
});
