import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

import { describeDesktopModelStatus } from '../services/engines/desktopStatus';
import { DesktopModelStatus } from '../types';

const require = createRequire(import.meta.url);

interface ModelServiceStatus {
  status: string;
  modelName: string;
  progress?: number;
  message?: string;
}

interface ModelService {
  getStatus(): ModelServiceStatus;
  prepare(options?: { force?: boolean }): Promise<void>;
  download(): Promise<ModelServiceStatus>;
}

interface ModelServiceModule {
  createModelService(options: Record<string, unknown>): ModelService;
}

const modelServiceModule = require('../../electron/model-service.cjs') as ModelServiceModule;

const MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const MODEL_DIRECTORY = `/tmp/dotanote-test/models/${MODEL_NAME}`;

interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  ratio: number;
  percent: number | null;
}

interface DownloadOptions {
  modelsDirectory: string;
  url?: string;
  onProgress?: (progress: DownloadProgress) => void;
  onExtracting?: () => void;
}

interface ServiceOverrides {
  downloadModel?: (options: DownloadOptions) => Promise<string>;
  createRecognizer?: (modelDirectory: string) => unknown;
  verifyModel?: (modelDirectory: string) => {
    ok: boolean;
    missing: { name: string; reason: string }[];
  };
}

/**
 * Builds a service with the download, the recognizer and the verification
 * replaced, so the first-run path runs without the network and without the
 * model on disk.
 */
function createService(overrides: ServiceOverrides = {}) {
  const statuses: ModelServiceStatus[] = [];
  // The model is missing until the download "installs" it.
  let modelOnDisk = false;

  const downloadModel =
    overrides.downloadModel ??
    ((options: DownloadOptions): Promise<string> => {
      options.onProgress?.({ downloadedBytes: 50, totalBytes: 100, ratio: 0.5, percent: 50 });
      options.onExtracting?.();
      modelOnDisk = true;
      return Promise.resolve(MODEL_DIRECTORY);
    });

  const service = modelServiceModule.createModelService({
    getUserDataPath: () => '/tmp/dotanote-test',
    downloadModel,
    createRecognizer: overrides.createRecognizer ?? (() => ({ stub: true })),
    verifyModel:
      overrides.verifyModel ??
      (() =>
        modelOnDisk
          ? { ok: true, missing: [] }
          : { ok: false, missing: [{ name: 'encoder.int8.onnx', reason: 'missing' }] }),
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

describe('model service first run (T5.3)', () => {
  it('walks through every step of the first run', async () => {
    const { service, statuses } = createService();

    await service.prepare();

    expect(statuses.map((status) => status.status)).toEqual([
      'downloading',
      'downloading',
      'extracting',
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

  it('logs the model as loaded after the download and the extraction', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      const { service } = createService();
      await service.prepare();

      const messages = log.mock.calls.map((call) => String(call[0]));
      const downloaded = messages.findIndex((message) => message.includes('MODEL_DOWNLOAD_DONE'));
      const extracted = messages.findIndex((message) => message.includes('MODEL_EXTRACTED'));
      const loaded = messages.findIndex((message) => message.includes('MODEL_LOADED'));

      expect(downloaded).toBeGreaterThanOrEqual(0);
      expect(extracted).toBeGreaterThan(downloaded);
      expect(loaded).toBeGreaterThan(extracted);
    } finally {
      log.mockRestore();
    }
  });

  it('skips the download when the model is already on disk', async () => {
    const downloadModel = vi.fn((): Promise<string> => Promise.resolve(MODEL_DIRECTORY));
    const { service, statuses } = createService({
      downloadModel,
      verifyModel: () => ({ ok: true, missing: [] }),
    });

    await service.prepare();

    expect(downloadModel).not.toHaveBeenCalled();
    expect(statuses.map((status) => status.status)).toEqual(['loading', 'ready']);
  });
});

describe('model service failures (T5.3)', () => {
  it('ends in an error with a message when the download fails', async () => {
    const { service, statuses } = createService({
      downloadModel: () => Promise.reject(new Error('the network is down')),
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
      downloadModel: (options: DownloadOptions) => {
        options.onExtracting?.();
        return Promise.reject(new Error('the archive is broken'));
      },
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/the archive is broken/);
  });

  it('ends in an error when the downloaded model is incomplete', async () => {
    const { service, statuses } = createService({
      verifyModel: () => ({
        ok: false,
        missing: [{ name: 'encoder.int8.onnx', reason: 'missing' }],
      }),
    });

    await service.prepare();

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('error');
    expect(last.message).toMatch(/incomplete/i);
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
      downloadModel: () => Promise.reject(new Error('the network is down')),
    });

    await service.prepare();

    const loading = statuses.filter((status) => status.status === 'loading');
    expect(loading).toHaveLength(0);
    expect(service.getStatus().status).toBe('error');
  });
});
