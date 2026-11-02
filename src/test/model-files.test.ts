import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface RuntimeFileSpec {
  role: string;
  name: string;
  bytes: number;
  sha256: string;
}

interface ModelSpec {
  id: string;
  directoryName: string;
  files: RuntimeFileSpec[];
}

interface VerifiedFile {
  name: string;
  bytes: number;
  mtimeMs: number;
  sha256: string;
}

interface VerificationResult {
  ok: boolean;
  directory: string;
  files: VerifiedFile[];
  missing: { name: string; reason: string }[];
  markerUsed: boolean;
  hashed: number;
}

interface VerificationOptions {
  hashFile?: (filePath: string) => string;
  onHash?: (fileName: string) => void;
}

interface ModelFilesModule {
  MODEL_ARCHIVE_URL: string;
  MODEL_DIRECTORY_NAME: string;
  REQUIRED_MODEL_FILES: { name: string; bytes: number; sha256: string }[];
  VERIFICATION_MARKER_NAME: string;
  resolveModelDirectory(input: {
    userDataPath: string;
    envOverride?: string;
    model?: ModelSpec;
  }): string;
  verifyModelDirectory(
    directory: string,
    model: ModelSpec,
    options?: VerificationOptions
  ): Promise<VerificationResult>;
  verifyAndMarkModelDirectory(
    directory: string,
    model: ModelSpec,
    options?: VerificationOptions
  ): Promise<VerificationResult>;
  computeDownloadProgress(downloadedBytes: number, totalBytes: number): {
    downloadedBytes: number;
    totalBytes: number;
    ratio: number;
    percent: number | null;
  };
}

const modelFiles = require('../../electron/model-files.cjs') as ModelFilesModule;

const FIXTURE_FILES: Record<string, string> = {
  'encoder.int8.onnx': 'encoder payload',
  'decoder.int8.onnx': 'decoder payload',
  'joiner.int8.onnx': 'joiner payload',
  'tokens.txt': 'tokens payload',
};

/** A temporary directory that the test cleans up when it finishes. */
function createScratchDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * Writes the runtime files of a fake model and returns the model with the
 * digests of those files.
 */
function writeFixtureModel(directory: string, modelId = 'fixture-model'): ModelSpec {
  const files = Object.entries(FIXTURE_FILES).map(([name, content]) => {
    writeFileSync(join(directory, name), content);

    return {
      role: name.split('.')[0],
      name,
      bytes: Buffer.byteLength(content),
      sha256: createHash('sha256').update(content).digest('hex'),
    };
  });

  return { id: modelId, directoryName: modelId, files };
}

describe('model directory resolution', () => {
  it('uses the Electron userData folder when there is no override', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/Users/test/Library/Application Support/dotanote',
      model: { id: 'fixture-model', directoryName: 'fixture-model', files: [] },
    });

    expect(directory).toContain('models');
    expect(directory.endsWith('fixture-model')).toBe(true);
  });

  it('prefers the developer override when it is set', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/Users/test/Library/Application Support/dotanote',
      envOverride: '/Users/test/dotanote/spikes/desktop-macos/models/parakeet',
      model: { id: 'fixture-model', directoryName: 'fixture-model', files: [] },
    });

    expect(directory).toBe('/Users/test/dotanote/spikes/desktop-macos/models/parakeet');
  });

  it('ignores a blank override', () => {
    const directory = modelFiles.resolveModelDirectory({
      userDataPath: '/tmp/dotanote',
      envOverride: '   ',
      model: { id: 'fixture-model', directoryName: 'fixture-model', files: [] },
    });

    expect(directory).toContain('fixture-model');
  });
});

describe('model verification by digest', () => {
  it('accepts a directory whose files match the catalog', async () => {
    const scratch = createScratchDirectory('dotanote-verify-');
    try {
      const model = writeFixtureModel(scratch);

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(true);
      expect(verification.missing).toEqual([]);
      expect(verification.files.map((file) => file.name)).toEqual(
        model.files.map((file) => file.name)
      );
      expect(verification.files.map((file) => file.sha256)).toEqual(
        model.files.map((file) => file.sha256)
      );
      expect(verification.hashed).toBe(model.files.length);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reports a file whose digest does not match', async () => {
    const scratch = createScratchDirectory('dotanote-verify-');
    try {
      const model = writeFixtureModel(scratch);
      const encoder = model.files.find((file) => file.name === 'encoder.int8.onnx');
      writeFileSync(join(scratch, 'encoder.int8.onnx'), 'ENCODER PAYLOAD'.padEnd(encoder?.bytes ?? 0, '.'));

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(false);
      expect(verification.missing).toContainEqual({
        name: 'encoder.int8.onnx',
        reason: 'hash-mismatch',
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reports a file whose size does not match', async () => {
    const scratch = createScratchDirectory('dotanote-verify-');
    try {
      const model = writeFixtureModel(scratch);
      writeFileSync(join(scratch, 'decoder.int8.onnx'), 'short');

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(false);
      expect(verification.missing).toContainEqual({
        name: 'decoder.int8.onnx',
        reason: 'size-mismatch',
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reports a missing file', async () => {
    const scratch = createScratchDirectory('dotanote-verify-');
    try {
      const model = writeFixtureModel(scratch);
      rmSync(join(scratch, 'joiner.int8.onnx'));

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(false);
      expect(verification.missing).toContainEqual({
        name: 'joiner.int8.onnx',
        reason: 'missing',
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('verification marker', () => {
  it('writes the sizes, the mtimes and the digests of the verified files', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);

      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      const marker = JSON.parse(
        readFileSync(join(scratch, modelFiles.VERIFICATION_MARKER_NAME), 'utf8')
      ) as {
        modelId: string;
        files: { name: string; bytes: number; mtimeMs: number; sha256: string }[];
      };

      expect(marker.modelId).toBe(model.id);
      expect(marker.files).toHaveLength(model.files.length);

      for (const file of marker.files) {
        const expected = model.files.find((entry) => entry.name === file.name);
        expect(file.bytes).toBe(expected?.bytes);
        expect(file.sha256).toBe(expected?.sha256);
        expect(file.mtimeMs).toBeGreaterThan(0);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('trusts the marker when the files have not changed', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);
      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      const hashFile = () => {
        throw new Error('The files must not be hashed again.');
      };

      const verification = await modelFiles.verifyModelDirectory(scratch, model, { hashFile });

      expect(verification.ok).toBe(true);
      expect(verification.markerUsed).toBe(true);
      expect(verification.hashed).toBe(0);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('hashes again when a file changed since the marker was written', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);
      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      const encoder = join(scratch, 'encoder.int8.onnx');
      const later = new Date(statSync(encoder).mtimeMs + 5000);
      utimesSync(encoder, later, later);

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(true);
      expect(verification.markerUsed).toBe(false);
      // Only the file that changed is hashed again.
      expect(verification.hashed).toBe(1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reports a file whose size changed since the marker was written', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);
      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      writeFileSync(join(scratch, 'tokens.txt'), 'other tokens');

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(false);
      expect(verification.missing).toContainEqual({
        name: 'tokens.txt',
        reason: 'size-mismatch',
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('ignores the marker of another model', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);
      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      const other = { ...model, id: 'another-model' };
      const verification = await modelFiles.verifyModelDirectory(scratch, other);

      expect(verification.markerUsed).toBe(false);
      expect(verification.hashed).toBe(model.files.length);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('hashes a model that was installed without a marker', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);

      const verification = await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      expect(verification.ok).toBe(true);
      expect(verification.markerUsed).toBe(false);
      expect(verification.hashed).toBe(model.files.length);
      expect(
        JSON.parse(readFileSync(join(scratch, modelFiles.VERIFICATION_MARKER_NAME), 'utf8'))
      ).toMatchObject({ modelId: model.id });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('trusts the marker for a file that changed with the same size and the same mtime', async () => {
    const scratch = createScratchDirectory('dotanote-marker-');
    try {
      const model = writeFixtureModel(scratch);
      await modelFiles.verifyAndMarkModelDirectory(scratch, model);

      const encoder = join(scratch, 'encoder.int8.onnx');
      const mtime = statSync(encoder).mtime;
      writeFileSync(encoder, 'ENCODER PAYLOAD'.padEnd(model.files[0].bytes, '.'));
      utimesSync(encoder, mtime, mtime);

      const verification = await modelFiles.verifyModelDirectory(scratch, model);

      expect(verification.ok).toBe(true);
      expect(verification.hashed).toBe(0);
      expect(verification.markerUsed).toBe(true);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('download progress', () => {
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
