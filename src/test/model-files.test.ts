import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface ModelFileSpec {
  name: string;
  minBytes: number;
}

interface ModelVerification {
  ok: boolean;
  directory: string;
  files: { name: string; bytes: number }[];
  missing: { name: string; reason: string }[];
}

interface ModelFilesModule {
  MODEL_ARCHIVE_URL: string;
  MODEL_DIRECTORY_NAME: string;
  REQUIRED_MODEL_FILES: ModelFileSpec[];
  resolveModelDirectory(input: { userDataPath: string; envOverride?: string }): string;
  verifyModelDirectory(
    directory: string,
    statFile?: (filePath: string) => number | null
  ): ModelVerification;
  computeDownloadProgress(downloadedBytes: number, totalBytes: number): {
    downloadedBytes: number;
    totalBytes: number;
    ratio: number;
    percent: number | null;
  };
}

const modelFiles = require('../../electron/model-files.cjs') as ModelFilesModule;

const ALL_FILES_PRESENT: Record<string, number> = {
  'encoder.int8.onnx': 652184281,
  'decoder.int8.onnx': 11845275,
  'joiner.int8.onnx': 6355277,
  'tokens.txt': 93939,
};

function statFileFor(sizes: Record<string, number>) {
  return (filePath: string): number | null => {
    const name = filePath.split('/').pop() ?? filePath;
    return name in sizes ? sizes[name] : null;
  };
}

describe('model directory resolution (T5.3)', () => {
  it('uses the Electron userData folder when there is no override', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/Users/test/Library/Application Support/dotanote',
    });

    expect(directory).toContain('models');
    expect(directory.endsWith(modelFiles.MODEL_DIRECTORY_NAME)).toBe(true);
  });

  it('prefers the developer override when it is set', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/Users/test/Library/Application Support/dotanote',
      envOverride: '/Users/test/dotanote/spikes/desktop-macos/models/parakeet',
    });

    expect(directory).toBe('/Users/test/dotanote/spikes/desktop-macos/models/parakeet');
  });

  it('ignores a blank override', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/tmp/dotanote',
      envOverride: '   ',
    });

    expect(directory).toContain(modelFiles.MODEL_DIRECTORY_NAME);
  });
});

describe('model verification (T5.3)', () => {
  it('accepts a folder with every required file', () => {
    const verification = modelFiles.verifyModelDirectory(
      '/models/parakeet',
      statFileFor(ALL_FILES_PRESENT)
    );

    expect(verification.ok).toBe(true);
    expect(verification.missing).toEqual([]);
    expect(verification.files.map((file) => file.name)).toEqual(
      modelFiles.REQUIRED_MODEL_FILES.map((file) => file.name)
    );
  });

  it('reports a missing file', () => {
    const sizes = { ...ALL_FILES_PRESENT };
    delete sizes['joiner.int8.onnx'];

    const verification = modelFiles.verifyModelDirectory('/models/parakeet', statFileFor(sizes));

    expect(verification.ok).toBe(false);
    expect(verification.missing).toEqual([{ name: 'joiner.int8.onnx', reason: 'missing' }]);
  });

  it('reports a file that is too small to be the real model', () => {
    const sizes = { ...ALL_FILES_PRESENT, 'encoder.int8.onnx': 1024 };

    const verification = modelFiles.verifyModelDirectory('/models/parakeet', statFileFor(sizes));

    expect(verification.ok).toBe(false);
    expect(verification.missing).toEqual([{ name: 'encoder.int8.onnx', reason: 'too-small' }]);
  });

  it('requires the encoder, decoder, joiner and tokens', () => {
    expect(modelFiles.REQUIRED_MODEL_FILES.map((file) => file.name)).toEqual([
      'encoder.int8.onnx',
      'decoder.int8.onnx',
      'joiner.int8.onnx',
      'tokens.txt',
    ]);
  });
});

describe('download progress (T5.3)', () => {
  it('reports the ratio and percentage of downloaded bytes', () => {
    expect(modelFiles.computeDownloadProgress(250, 1000)).toEqual({
      downloadedBytes: 250,
      totalBytes: 1000,
      ratio: 0.25,
      percent: 25,
    });
  });

  it('reports zero progress before the first byte arrives', () => {
    expect(modelFiles.computeDownloadProgress(0, 1000)).toEqual({
      downloadedBytes: 0,
      totalBytes: 1000,
      ratio: 0,
      percent: 0,
    });
  });

  it('caps the ratio at one when the server sends more bytes than announced', () => {
    const progress = modelFiles.computeDownloadProgress(1500, 1000);

    expect(progress.ratio).toBe(1);
    expect(progress.percent).toBe(100);
  });

  it('keeps the percentage unknown when the total size is unknown', () => {
    const progress = modelFiles.computeDownloadProgress(500, 0);

    expect(progress.ratio).toBe(0);
    expect(progress.percent).toBeNull();
  });
});
