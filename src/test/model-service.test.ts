import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

import { describeDesktopModelStatus } from '../services/engines/desktopStatus';
import { DesktopModelStatus } from '../types';

const require = createRequire(import.meta.url);

interface ModelServiceStatus {
  status: string;
  modelName: string;
  modelId?: string;
  progress?: number;
  message?: string;
}

interface ModelCatalogEntry {
  modelId: string;
  displayName: string;
  kind: string;
  status: string;
}

interface ModelCatalog {
  defaultModelId: string;
  models: ModelCatalogEntry[];
}

interface ModelService {
  getStatus(): ModelServiceStatus;
  getModelCatalog(): ModelCatalog;
  prepare(options?: { force?: boolean }): Promise<void>;
  download(): Promise<ModelServiceStatus>;
}

interface ModelServiceModule {
  createModelService(options: Record<string, unknown>): ModelService;
}

const modelServiceModule = require('../../electron/model-service.cjs') as ModelServiceModule;

const MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const MODEL_ID = 'parakeet-tdt-0.6b-v3-int8';

interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  ratio: number;
  percent: number | null;
}

interface InstallOptions {
  model: { id: string; directoryName: string };
  modelsDirectory: string;
  onProgress?: (progress: DownloadProgress) => void;
  onExtracting?: () => void;
  onVerifying?: () => void;
}

interface VerificationResult {
  ok: boolean;
  files: { name: string; bytes: number; mtimeMs: number; sha256: string }[];
  missing: { name: string; reason: string }[];
  markerUsed: boolean;
  hashed: number;
}

interface ServiceOverrides {
  installModel?: (options: InstallOptions) => Promise<VerificationResult>;
  createRecognizer?: (modelDirectory: string) => unknown;
  envOverride?: string;
  verifyModel?: (
    directory: string,
    model: { id: string },
    options?: { onHash?: (fileName: string) => void }
  ) => VerificationResult;
}

function verifiedResult(overrides: Partial<VerificationResult> = {}): VerificationResult {
  return {
    ok: true,
    files: [],
    missing: [],
    markerUsed: false,
    hashed: 0,
    ...overrides,
  };
}

/**
 * Builds a service with the installation, the recognizer and the
 * verification replaced, so the first-run path runs without the network and
 * without the model on disk.
 */
function createService(overrides: ServiceOverrides = {}) {
  const statuses: ModelServiceStatus[] = [];
  // The model is missing until the download "installs" it.
  let modelOnDisk = false;

  const installModel =
    overrides.installModel ??
    ((options: InstallOptions): Promise<VerificationResult> => {
      options.onProgress?.({ downloadedBytes: 50, totalBytes: 100, ratio: 0.5, percent: 50 });
      options.onExtracting?.();
      options.onVerifying?.();
      modelOnDisk = true;
      return Promise.resolve(verifiedResult());
    });

  const service = modelServiceModule.createModelService({
    getUserDataPath: () => '/tmp/dotanote-test',
    envOverride: overrides.envOverride,
    installModel,
    createRecognizer: overrides.createRecognizer ?? (() => ({ stub: true })),
    verifyModel:
      overrides.verifyModel ??
      (() =>
        modelOnDisk
          ? verifiedResult({ markerUsed: true })
          : verifiedResult({
              ok: false,
              missing: [{ name: 'encoder.int8.onnx', reason: 'missing' }],
            })),
    onStatusChange: (status: ModelServiceStatus) => {
      statuses.push(status);
    },
  });

  return { service, statuses };
}

/** The message the user sees for every status the service publishes. */
function messagesFor(statuses: ModelServiceStatus[]): string[] {
  return statuses.map(
    (status) =>
      describeDesktopModelStatus(status as DesktopModelStatus, { hasCloudKeys: false }).message
  );
}

describe('model service first run', () => {
  it('walks through every step of the first run', async () => {
    const { service, statuses } = createService();

    await service.prepare();

    expect(statuses.map((status) => status.status)).toEqual([
      'downloading',
      'downloading',
      'extracting',
      'verifying',
      'loading',
      'ready',
    ]);
  });

  it('shows a different message for every step, so a long step is never read as a stuck app', async () => {
    const { service, statuses } = createService();

    await service.prepare();

    expect(messagesFor(statuses)).toEqual([
      'Downloading model… 0%',
      'Downloading model… 50%',
      'Extracting model…',
      'Verifying model…',
      'Loading model…',
      'Model ready',
    ]);
  });

  it('never shows the loading copy while the archive is being extracted', async () => {
    const { service, statuses } = createService();

    await service.prepare();

    const extracting = statuses.find((status) => status.status === 'extracting');
    const message = describeDesktopModelStatus(extracting as DesktopModelStatus, {
      hasCloudKeys: false,
    });

    expect(message.message).not.toBe('Loading model…');
    expect(message.indicator).toBe('spinner');
    expect(message.message).not.toContain('%');
  });

  it('never shows a percentage while the model is verified', async () => {
    const { service, statuses } = createService();

    await service.prepare();

    const verifying = statuses.find((status) => status.status === 'verifying');
    const message = describeDesktopModelStatus(verifying as DesktopModelStatus, {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Verifying model…');
    expect(message.indicator).toBe('spinner');
    expect(message.message).not.toContain('%');
  });

  it('logs the model as loaded after the download and the extraction', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      const { service } = createService();
      await service.prepare();

      const messages = log.mock.calls.map((call) => String(call[0]));
      const downloaded = messages.findIndex((message) => message.includes('MODEL_DOWNLOAD_DONE'));
      const installed = messages.findIndex((message) => message.includes('MODEL_INSTALLED'));
      const loaded = messages.findIndex((message) => message.includes('MODEL_LOADED'));

      expect(downloaded).toBeGreaterThanOrEqual(0);
      expect(installed).toBeGreaterThan(downloaded);
      expect(loaded).toBeGreaterThan(installed);
    } finally {
      log.mockRestore();
    }
  });

  it('skips the download when the model is already on disk', async () => {
    const installModel = vi.fn((): Promise<VerificationResult> => Promise.resolve(verifiedResult()));
    const { service, statuses } = createService({
      installModel,
      verifyModel: () => verifiedResult({ markerUsed: true }),
    });

    await service.prepare();

    expect(installModel).not.toHaveBeenCalled();
    expect(statuses.map((status) => status.status)).toEqual(['loading', 'ready']);
  });

  it('verifies a model that was installed without a marker, without downloading it again', async () => {
    const installModel = vi.fn((): Promise<VerificationResult> => Promise.resolve(verifiedResult()));
    let verifications = 0;
    const { service, statuses } = createService({
      installModel,
      // The first verification hashes the files and writes the marker; the
      // second one trusts it.
      verifyModel: (_directory, _model, options) => {
        verifications += 1;
        if (verifications === 1) {
          options?.onHash?.('encoder.int8.onnx');
          return verifiedResult({ hashed: 4 });
        }
        return verifiedResult({ markerUsed: true });
      },
    });

    await service.prepare();

    expect(installModel).not.toHaveBeenCalled();
    expect(statuses.map((status) => status.status)).toEqual(['verifying', 'loading', 'ready']);
  });

  it('does not show the loading copy before the model is verified', async () => {
    const { service, statuses } = createService({
      verifyModel: (_directory, _model, options) => {
        options?.onHash?.('encoder.int8.onnx');
        return verifiedResult({ hashed: 4 });
      },
    });

    expect(service.getStatus().status).toBe('verifying');

    await service.prepare();

    expect(statuses.map((status) => status.status)).toEqual(['verifying', 'loading', 'ready']);
  });

  it('verifies the model once per start', async () => {
    const verifyModel = vi.fn(
      (_directory: string, _model: { id: string }, options?: { onHash?: (fileName: string) => void }) => {
        options?.onHash?.('encoder.int8.onnx');
        return verifiedResult({ hashed: 4 });
      }
    );
    const { service } = createService({ verifyModel });

    await service.prepare();

    expect(verifyModel).toHaveBeenCalledTimes(1);
  });
});

describe('model service status per model', () => {
  it('reports a status for every model of the catalog', () => {
    const { service } = createService();

    const catalog = service.getModelCatalog();

    expect(catalog.defaultModelId).toBe(MODEL_ID);
    expect(catalog.models.map((entry) => entry.modelId)).toEqual([
      'parakeet-tdt-0.6b-v3-int8',
      'parakeet-ultra-int8',
      'nemotron-3.5-streaming-560ms-int8',
    ]);
  });

  it('keeps the other models untouched while the default one is prepared', async () => {
    const { service } = createService();

    await service.prepare();

    const catalog = service.getModelCatalog();
    const ultra = catalog.models.find((entry) => entry.modelId === 'parakeet-ultra-int8');
    const nemotron = catalog.models.find(
      (entry) => entry.modelId === 'nemotron-3.5-streaming-560ms-int8'
    );

    expect(ultra?.status).toBe('not-installed');
    expect(nemotron?.status).toBe('not-installed');
  });

  it('keeps the status of the default model for the renderer', async () => {
    const { service } = createService();

    await service.prepare();

    const status = service.getStatus();

    expect(status.status).toBe('ready');
    expect(status.modelId).toBe(MODEL_ID);
    expect(status.modelName).toBe(MODEL_NAME);
  });
});

describe('model service with a developer override', () => {
  it('reports an error and keeps the folder when the override is incomplete', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'dotanote-override-'));
    try {
      const installModel = vi.fn((): Promise<VerificationResult> => Promise.resolve(verifiedResult()));
      const { service, statuses } = createService({
        installModel,
        envOverride: scratch,
        verifyModel: () =>
          verifiedResult({
            ok: false,
            missing: [{ name: 'encoder.int8.onnx', reason: 'missing' }],
          }),
      });

      await service.prepare();

      const last = statuses[statuses.length - 1];
      expect(last.status).toBe('error');
      expect(last.message).toMatch(/DOTANOTE_MODEL_DIR/);
      expect(installModel).not.toHaveBeenCalled();
      expect(existsSync(scratch)).toBe(true);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe('model service failures', () => {
  it('ends in an error with a message when the download fails', async () => {
    const { service, statuses } = createService({
      installModel: () => Promise.reject(new Error('the network is down')),
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/the network is down/);
    expect(
      describeDesktopModelStatus(last as DesktopModelStatus, { hasCloudKeys: false }).message
    ).toBe('Model unavailable');
  });

  it('ends in an error when the extraction fails', async () => {
    const { service, statuses } = createService({
      installModel: (options: InstallOptions) => {
        options.onExtracting?.();
        return Promise.reject(new Error('the archive is broken'));
      },
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/the archive is broken/);
  });

  it('ends in an error when the downloaded model does not match the catalog', async () => {
    const { service, statuses } = createService({
      installModel: () =>
        Promise.reject(
          new Error('The downloaded model does not match the catalog: encoder.int8.onnx.')
        ),
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/encoder\.int8\.onnx/);
  });

  it('leaves the other models alone when one of them fails', async () => {
    const { service } = createService({
      installModel: () => Promise.reject(new Error('the network is down')),
    });

    await service.prepare();

    const catalog = service.getModelCatalog();
    const ultra = catalog.models.find((entry) => entry.modelId === 'parakeet-ultra-int8');

    expect(ultra?.status).toBe('not-installed');
  });

  it('ends in an error when the recognizer cannot be created', async () => {
    const { service, statuses } = createService({
      createRecognizer: () => {
        throw new Error('the model file is not a model');
      },
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/not a model/);
  });

  it('never leaves the app in the loading state after a failure', async () => {
    const { service, statuses } = createService({
      installModel: () => Promise.reject(new Error('the network is down')),
    });

    await service.prepare();

    const loading = statuses.filter((status) => status.status === 'loading');
    expect(loading).toHaveLength(0);
    expect(service.getStatus().status).toBe('error');
  });
});
