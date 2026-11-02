import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface RuntimeFileSpec {
  role: string;
  name: string;
  bytes: number;
  sha256: string;
  url?: string | null;
}

interface ArchiveSource {
  type: 'archive';
  url: string;
  bytes: number | null;
  sha256: string | null;
}

interface FileSource {
  type: 'files';
  repository: string;
  revision: string;
  baseUrl: string;
}

interface ModelSpec {
  id: string;
  displayName: string;
  modelName: string;
  kind: 'offline' | 'streaming';
  directoryName: string;
  source: ArchiveSource | FileSource;
  files: RuntimeFileSpec[];
  totalBytes: number;
}

interface VerificationResult {
  ok: boolean;
  directory: string;
  files: { name: string; bytes: number; mtimeMs: number; sha256: string }[];
  missing: { name: string; reason: string }[];
  markerUsed: boolean;
  hashed: number;
}

interface InstallOptions {
  model: ModelSpec;
  modelsDirectory: string;
  url?: string;
  onProgress?: (progress: {
    downloadedBytes: number;
    totalBytes: number;
    ratio: number;
    percent: number | null;
  }) => void;
  onExtracting?: () => void;
  onVerifying?: () => void;
  fetchFn?: (url: string) => Promise<Response>;
  verifyDirectory?: (directory: string, model: ModelSpec) => VerificationResult;
}

interface ModelDownloadModule {
  installModel(options: InstallOptions): Promise<VerificationResult>;
}

const modelDownload = require('../../electron/model-download.cjs') as ModelDownloadModule;

const FIXTURE_CONTENTS: Record<string, string> = {
  'encoder.int8.onnx': 'encoder payload',
  'decoder.int8.onnx': 'decoder payload',
  'joiner.int8.onnx': 'joiner payload',
  'tokens.txt': 'tokens payload',
};

function digestOf(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

/** A temporary directory that the test cleans up when it finishes. */
function createScratchDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** The runtime files of a fake model, with the digests of their content. */
function fixtureFiles(): RuntimeFileSpec[] {
  return Object.entries(FIXTURE_CONTENTS).map(([name, content]) => ({
    role: name.split('.')[0],
    name,
    bytes: Buffer.byteLength(content),
    sha256: digestOf(content),
  }));
}

/**
 * Builds the official archive of a model: a bzip2 tarball with the model
 * folder inside, the same shape the k2-fsa release has.
 */
function buildArchive(scratch: string, directoryName: string): Buffer {
  const modelDirectory = join(scratch, directoryName);
  execFileSync('mkdir', ['-p', modelDirectory]);

  for (const [name, content] of Object.entries(FIXTURE_CONTENTS)) {
    writeFileSync(join(modelDirectory, name), content);
  }

  const archivePath = join(scratch, `${directoryName}.tar.bz2`);
  execFileSync('tar', ['-cjf', archivePath, '-C', scratch, directoryName]);

  return readFileSync(archivePath);
}

function archiveModel(
  directoryName: string,
  archive: Buffer,
  overrides: { sha256?: string | null; url?: string } = {}
): ModelSpec {
  return {
    id: directoryName,
    displayName: directoryName,
    modelName: directoryName,
    kind: 'offline',
    directoryName,
    source: {
      type: 'archive',
      url: overrides.url ?? `https://example.test/${directoryName}.tar.bz2`,
      bytes: archive.length,
      sha256: overrides.sha256 === undefined ? digestOf(archive) : overrides.sha256,
    },
    files: fixtureFiles(),
    totalBytes: fixtureFiles().reduce((total, file) => total + file.bytes, 0),
  };
}

/** A fetch stub that answers with the bytes of each fixture file. */
function fixtureFetch(overrides: Record<string, string> = {}) {
  return (url: string): Promise<Response> => {
    const name = url.split('/').pop() ?? '';
    const content = overrides[name] ?? FIXTURE_CONTENTS[name];

    if (content === undefined) {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }

    return Promise.resolve(
      new Response(content, {
        headers: { 'content-length': String(Buffer.byteLength(content)) },
      })
    );
  };
}

describe('model installation from an archive', () => {
  it('downloads, extracts and verifies every runtime file', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive);
      const steps: string[] = [];

      const verification = await modelDownload.installModel({
        model,
        modelsDirectory,
        fetchFn: () =>
          Promise.resolve(
            new Response(archive, { headers: { 'content-length': String(archive.length) } })
          ),
        onExtracting: () => steps.push('extracting'),
        onVerifying: () => steps.push('verifying'),
      });

      expect(verification.ok).toBe(true);
      expect(verification.missing).toEqual([]);
      expect(steps).toEqual(['extracting', 'verifying']);
      expect(existsSync(join(modelsDirectory, 'fixture-archive-model', 'encoder.int8.onnx'))).toBe(
        true
      );
      expect(existsSync(join(modelsDirectory, 'fixture-archive-model', '.tar.bz2'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('removes the archive after the extraction', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive);

      await modelDownload.installModel({
        model,
        modelsDirectory,
        fetchFn: () =>
          Promise.resolve(
            new Response(archive, { headers: { 'content-length': String(archive.length) } })
          ),
      });

      expect(existsSync(join(modelsDirectory, 'fixture-archive-model.tar.bz2'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('fails when the archive does not match the expected digest', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive, {
        sha256: digestOf('another archive'),
      });

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: () =>
            Promise.resolve(
              new Response(archive, { headers: { 'content-length': String(archive.length) } })
            ),
        })
      ).rejects.toThrow(/digest/i);

      expect(existsSync(join(modelsDirectory, 'fixture-archive-model.tar.bz2'))).toBe(false);
      expect(existsSync(join(modelsDirectory, 'fixture-archive-model'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('removes the files that do not match the catalog and leaves the other models alone', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive);
      const sibling = join(modelsDirectory, 'another-model');
      execFileSync('mkdir', ['-p', sibling]);
      writeFileSync(join(sibling, 'encoder.int8.onnx'), 'another model');

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: () =>
            Promise.resolve(
              new Response(archive, { headers: { 'content-length': String(archive.length) } })
            ),
          verifyDirectory: () => ({
            ok: false,
            directory: '',
            files: [],
            missing: [{ name: 'encoder.int8.onnx', reason: 'hash-mismatch' }],
            markerUsed: false,
            hashed: 1,
          }),
        })
      ).rejects.toThrow(/encoder\.int8\.onnx/);

      expect(existsSync(join(modelsDirectory, 'fixture-archive-model', 'encoder.int8.onnx'))).toBe(
        false
      );
      expect(readFileSync(join(sibling, 'encoder.int8.onnx'), 'utf8')).toBe('another model');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('keeps a folder of a previous install when the archive digest does not match', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive, {
        sha256: digestOf('another archive'),
      });
      const installed = join(modelsDirectory, 'fixture-archive-model');
      execFileSync('mkdir', ['-p', installed]);
      writeFileSync(join(installed, 'encoder.int8.onnx'), 'the previous install');

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: () =>
            Promise.resolve(
              new Response(archive, { headers: { 'content-length': String(archive.length) } })
            ),
        })
      ).rejects.toThrow(/digest/i);

      expect(readFileSync(join(installed, 'encoder.int8.onnx'), 'utf8')).toBe('the previous install');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('keeps a folder of a previous install when the verification fails with a read error', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = archiveModel('fixture-archive-model', archive);
      const installed = join(modelsDirectory, 'fixture-archive-model');
      execFileSync('mkdir', ['-p', installed]);
      writeFileSync(join(installed, 'notes.txt'), 'the previous install');

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: () =>
            Promise.resolve(
              new Response(archive, { headers: { 'content-length': String(archive.length) } })
            ),
          verifyDirectory: () => {
            throw new Error('EACCES: permission denied');
          },
        })
      ).rejects.toThrow(/EACCES/);

      expect(readFileSync(join(installed, 'notes.txt'), 'utf8')).toBe('the previous install');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('refuses a model whose folder name escapes the models directory', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const archive = buildArchive(scratch, 'fixture-archive-model');
      const model = { ...archiveModel('fixture-archive-model', archive), directoryName: '../escaped' };

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: () =>
            Promise.resolve(
              new Response(archive, { headers: { 'content-length': String(archive.length) } })
            ),
        })
      ).rejects.toThrow(/unsafe/i);

      expect(existsSync(join(scratch, 'escaped'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('refuses a runtime file whose name escapes the folder of the model', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const baseUrl = 'https://huggingface.test/repo/resolve/revision';
      const model: ModelSpec = {
        id: 'fixture-file-model',
        displayName: 'fixture file model',
        modelName: 'fixture-file-model',
        kind: 'offline',
        directoryName: 'fixture-file-model',
        source: { type: 'files', repository: 'owner/repo', revision: 'revision', baseUrl },
        files: fixtureFiles().map((file) => ({ ...file, url: `${baseUrl}/${file.name}` })),
        totalBytes: fixtureFiles().reduce((total, file) => total + file.bytes, 0),
      };
      const escaping = {
        ...model,
        files: model.files.map((file) =>
          file.name === 'encoder.int8.onnx' ? { ...file, name: '../escaped.int8.onnx' } : file
        ),
      };

      await expect(
        modelDownload.installModel({
          model: escaping,
          modelsDirectory,
          fetchFn: fixtureFetch(),
        })
      ).rejects.toThrow(/unsafe/i);

      expect(existsSync(join(modelsDirectory, 'escaped.int8.onnx'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('model installation file by file', () => {
  it('downloads every runtime file from its own URL', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const baseUrl = 'https://huggingface.test/repo/resolve/revision';
      const model: ModelSpec = {
        id: 'fixture-file-model',
        displayName: 'fixture file model',
        modelName: 'fixture-file-model',
        kind: 'offline',
        directoryName: 'fixture-file-model',
        source: {
          type: 'files',
          repository: 'owner/repo',
          revision: 'revision',
          baseUrl,
        },
        files: fixtureFiles().map((file) => ({
          ...file,
          url: `${baseUrl}/${file.name}`,
        })),
        totalBytes: fixtureFiles().reduce((total, file) => total + file.bytes, 0),
      };

      const requested: string[] = [];
      const verification = await modelDownload.installModel({
        model,
        modelsDirectory,
        fetchFn: (url: string) => {
          requested.push(url);
          return fixtureFetch()(url);
        },
      });

      expect(verification.ok).toBe(true);
      expect(requested).toEqual(model.files.map((file) => file.url));
      expect(existsSync(join(modelsDirectory, 'fixture-file-model', 'encoder.int8.onnx'))).toBe(true);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('fails when a downloaded file does not match the catalog', async () => {
    const scratch = createScratchDirectory('dotanote-install-');
    const modelsDirectory = join(scratch, 'models');
    try {
      const baseUrl = 'https://huggingface.test/repo/resolve/revision';
      const model: ModelSpec = {
        id: 'fixture-file-model',
        displayName: 'fixture file model',
        modelName: 'fixture-file-model',
        kind: 'offline',
        directoryName: 'fixture-file-model',
        source: { type: 'files', repository: 'owner/repo', revision: 'revision', baseUrl },
        files: fixtureFiles().map((file) => ({ ...file, url: `${baseUrl}/${file.name}` })),
        totalBytes: fixtureFiles().reduce((total, file) => total + file.bytes, 0),
      };

      await expect(
        modelDownload.installModel({
          model,
          modelsDirectory,
          fetchFn: fixtureFetch({ 'encoder.int8.onnx': 'ENCODER PAYLOAD' }),
        })
      ).rejects.toThrow(/encoder\.int8\.onnx/);

      expect(existsSync(join(modelsDirectory, 'fixture-file-model', 'encoder.int8.onnx'))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
