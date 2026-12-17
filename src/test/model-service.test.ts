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
  languages: string[];
  license: { id: string; name: string; url: string; attribution: string };
}

interface ModelCatalog {
  defaultModelId: string;
  activeModelId: string;
  activeModelName: string;
  models: ModelCatalogEntry[];
}

interface TranscriptionResult {
  text: string;
  metadata: { modelId?: string; modelName: string; providerName: string };
  elapsedMs: number;
}

interface ModelService {
  getStatus(): ModelServiceStatus;
  getModelCatalog(): ModelCatalog;
  prepare(options?: { force?: boolean }): Promise<void>;
  download(): Promise<ModelServiceStatus>;
  selectModel(modelId: string, options?: { persist?: boolean }): Promise<ModelCatalog>;
  transcribe(buffer: ArrayBuffer): Promise<TranscriptionResult>;
  unload(): Promise<boolean>;
  isLoaded(): boolean;
  getLanguage(): string;
  languageFor(language: string): string;
  getLanguageChoices(): string[];
  setLanguage(language: string): Promise<{ reloaded: boolean; effective: string }>;
}

interface ModelServiceModule {
  createModelService(options: Record<string, unknown>): ModelService;
  languageChoices(model: { languages?: string[] }): string[];
  reconcileLanguage(
    model: { languages?: string[] },
    language: string
  ): { language: string; fellBack: boolean };
}

const modelServiceModule = require('../../electron/model-service.cjs') as ModelServiceModule;

const MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const MODEL_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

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

interface RecognizerAdapter {
  modelId: string;
  modelName: string;
  kind: string;
  transcribe(samples: Float32Array): string;
  release(): void;
}

interface ServiceOverrides {
  installModel?: (options: InstallOptions) => Promise<VerificationResult>;
  createRecognizer?: (
    model: { id: string; modelName: string },
    directory?: string,
    options?: { language?: string }
  ) => RecognizerAdapter;
  envOverride?: string;
  initialLanguage?: string;
  readSelectedModelId?: (userDataPath: string) => string;
  writeSelectedModelId?: (userDataPath: string, modelId: string) => void;
  verifyModel?: (
    directory: string,
    model: { id: string },
    options?: { onHash?: (fileName: string) => void }
  ) => VerificationResult | Promise<VerificationResult>;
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

function fakeAdapter(model: { id: string; modelName: string }): RecognizerAdapter {
  return {
    modelId: model.id,
    modelName: model.modelName,
    kind: 'offline',
    transcribe: () => `text from ${model.id}`,
    release: () => undefined,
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
    initialLanguage: overrides.initialLanguage,
    installModel,
    createRecognizer: overrides.createRecognizer ?? fakeAdapter,
    readSelectedModelId: overrides.readSelectedModelId ?? (() => MODEL_ID),
    writeSelectedModelId: overrides.writeSelectedModelId ?? (() => undefined),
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
      (
        _directory: string,
        _model: { id: string },
        options?: { onHash?: (fileName: string) => void }
      ) => {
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
    expect(catalog.models.map((entry) => entry.modelId).slice(0, 3)).toEqual([
      'parakeet-tdt-0.6b-v3-int8',
      'parakeet-ultra-int8',
      'nemotron-3.5-streaming-560ms-int8',
    ]);
    expect(catalog.models.length).toBeGreaterThanOrEqual(3);
  });

  it('reports the license and attribution of every model', () => {
    const { service } = createService();

    const licenses = service.getModelCatalog().models.map((entry) => entry.license);

    expect(licenses.slice(0, 3)).toEqual([
      {
        id: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3)',
      },
      {
        id: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution:
          'NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3) fine-tuned by ' +
          'Moondream (moondream/parakeet-ultra), converted to int8 by tpmaerk',
      },
      {
        id: 'OpenMDW-1.1',
        name: 'Open Model, Data, and Software License 1.1',
        url: 'https://openmdw.ai/license/1-1/',
        attribution:
          'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (nvidia/nemotron-3.5-asr-streaming-0.6b)',
      },
    ]);
    for (const license of licenses) {
      expect(license.id).not.toBe('');
      expect(license.url).toMatch(/^https:\/\//);
      expect(license.attribution).not.toBe('');
    }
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

  it('names the model that is active', async () => {
    const { service } = createService();

    await service.prepare();

    const catalog = service.getModelCatalog();

    expect(catalog.activeModelId).toBe(MODEL_ID);
    expect(catalog.activeModelName).toBe(MODEL_NAME);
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

describe('choosing a model', () => {
  it('rejects an id that the catalog does not know', async () => {
    const { service } = createService();

    await expect(service.selectModel('a-model-that-does-not-exist')).rejects.toThrow(
      /unknown model/i
    );
  });

  it('loads the streaming model like any other when the choice is not remembered', async () => {
    const installModel = vi.fn((): Promise<VerificationResult> => Promise.resolve(verifiedResult()));
    const { service } = createService({ installModel });

    await service.selectModel(NEMOTRON_ID, { persist: false });

    expect(service.getModelCatalog().activeModelId).toBe(NEMOTRON_ID);
  });

  it('refuses a remembered choice of a model the settings cannot offer, before any install', async () => {
    const installModel = vi.fn((): Promise<VerificationResult> => Promise.resolve(verifiedResult()));
    const { service } = createService({ installModel });
    await service.prepare();
    installModel.mockClear();

    await expect(service.selectModel(NEMOTRON_ID)).rejects.toThrow(/cannot be chosen yet/i);

    expect(installModel).not.toHaveBeenCalled();
    expect(service.getModelCatalog().activeModelId).toBe(MODEL_ID);
  });

  it('loads the chosen model and releases the previous one', async () => {
    const released: string[] = [];
    const { service } = createService({
      createRecognizer: (model: { id: string; modelName: string }) => ({
        ...fakeAdapter(model),
        release: () => released.push(model.id),
      }),
    });

    await service.prepare();
    await service.selectModel(ULTRA_ID);

    expect(released).toEqual([MODEL_ID]);
    expect(service.getModelCatalog().activeModelId).toBe(ULTRA_ID);
  });

  it('keeps the previous model when the new one cannot be loaded', async () => {
    const released: string[] = [];
    const { service } = createService({
      createRecognizer: (model: { id: string; modelName: string }) => {
        if (model.id === ULTRA_ID) {
          throw new Error('the model file is not a model');
        }
        return { ...fakeAdapter(model), release: () => released.push(model.id) };
      },
    });

    await service.prepare();

    await expect(service.selectModel(ULTRA_ID)).rejects.toThrow(/not a model/);
    expect(released).toEqual([]);
    expect(service.getModelCatalog().activeModelId).toBe(MODEL_ID);
  });

  it('remembers the model the user chose', async () => {
    const written: string[] = [];
    const { service } = createService({
      writeSelectedModelId: (_userDataPath: string, modelId: string) => {
        written.push(modelId);
      },
    });

    await service.selectModel(ULTRA_ID);

    expect(written).toEqual([ULTRA_ID]);
  });

  it('does not remember the model when the caller asks it not to', async () => {
    const written: string[] = [];
    const { service } = createService({
      writeSelectedModelId: (_userDataPath: string, modelId: string) => {
        written.push(modelId);
      },
    });

    await service.selectModel(ULTRA_ID, { persist: false });

    expect(written).toEqual([]);
  });

  it('starts with the model that was chosen in a previous run', () => {
    const { service } = createService({ readSelectedModelId: () => ULTRA_ID });

    expect(service.getModelCatalog().activeModelId).toBe(ULTRA_ID);
    expect(service.getStatus().modelId).toBe(ULTRA_ID);
  });

  it('waits for a running switch before it transcribes', async () => {
    const order: string[] = [];
    let openTheGate: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      openTheGate = resolve;
    });

    const { service } = createService({
      createRecognizer: (model: { id: string; modelName: string }) => ({
        ...fakeAdapter(model),
        transcribe: () => {
          order.push(`transcribe:${model.id}`);
          return 'text';
        },
        release: () => order.push(`release:${model.id}`),
      }),
      // Parakeet v3 is installed; the other model still has to be downloaded.
      verifyModel: (_directory: string, model: { id: string }) =>
        model.id === ULTRA_ID
          ? verifiedResult({
              ok: false,
              missing: [{ name: 'encoder.int8.onnx', reason: 'missing' }],
            })
          : verifiedResult({ markerUsed: true }),
      installModel: async (options: InstallOptions) => {
        order.push(`install:${options.model.id}`);
        await gate;
        return verifiedResult();
      },
    });

    await service.prepare();

    const switching = service.selectModel(ULTRA_ID);
    const transcribing = service.transcribe(new Float32Array([0]).buffer);

    // The transcription waits for the switch, so it cannot see a model that
    // is half loaded.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['install:parakeet-ultra-int8']);

    openTheGate?.();
    await switching;
    await transcribing;

    expect(order).toEqual([
      'install:parakeet-ultra-int8',
      'release:parakeet-tdt-0.6b-v3-int8',
      'transcribe:parakeet-ultra-int8',
    ]);
  });

  it('names the model that transcribed in the result', async () => {    const { service } = createService();

    await service.prepare();
    const result = await service.transcribe(new Float32Array([0]).buffer);

    expect(result.metadata.modelId).toBe(MODEL_ID);
    expect(result.metadata.modelName).toBe(MODEL_NAME);
    expect(result.text).toBe(`text from ${MODEL_ID}`);
  });

  it('does not let the startup preparation race a transcription', async () => {
    const order: string[] = [];
    const { service } = createService({
      // The verification is slow, so the operations overlap.
      verifyModel: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return verifiedResult({ hashed: 4 });
      },
      createRecognizer: (model: { id: string; modelName: string }) => {
        order.push(`load:${model.id}`);
        return {
          ...fakeAdapter(model),
          transcribe: () => {
            order.push(`transcribe:${model.id}`);
            return 'text';
          },
          release: () => order.push(`release:${model.id}`),
        };
      },
    });

    const preparing = service.prepare();
    const transcribing = service.transcribe(new Float32Array([0]).buffer);

    await Promise.all([preparing, transcribing]);

    // The model is loaded once: a second load would hold two models in
    // memory, because the first one is replaced without being released.
    expect(order.filter((entry) => entry === `load:${MODEL_ID}`)).toHaveLength(1);
    expect(order.filter((entry) => entry.startsWith('release:'))).toHaveLength(0);
    expect(order[order.length - 1]).toBe(`transcribe:${MODEL_ID}`);
  });

  it('does not let the startup preparation race a switch', async () => {
    const order: string[] = [];
    const { service } = createService({
      verifyModel: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return verifiedResult({ hashed: 4 });
      },
      createRecognizer: (model: { id: string; modelName: string }) => {
        order.push(`load:${model.id}`);
        return {
          ...fakeAdapter(model),
          transcribe: () => {
            order.push(`transcribe:${model.id}`);
            return 'text';
          },
          release: () => order.push(`release:${model.id}`),
        };
      },
    });

    const preparing = service.prepare();
    const switching = service.selectModel(ULTRA_ID);
    const transcribing = service.transcribe(new Float32Array([0]).buffer);

    await Promise.all([preparing, switching, transcribing]);

    // Every model is loaded once, the switch releases the model it replaces
    // and the transcription runs with the model that is active.
    expect(order.filter((entry) => entry === `load:${MODEL_ID}`)).toHaveLength(1);
    expect(order.filter((entry) => entry === `load:${ULTRA_ID}`)).toHaveLength(1);
    expect(order.filter((entry) => entry.startsWith('release:'))).toEqual([
      `release:${MODEL_ID}`,
    ]);
    expect(order[order.length - 1]).toBe(`transcribe:${ULTRA_ID}`);
    expect(service.getModelCatalog().activeModelId).toBe(ULTRA_ID);
    expect(service.getStatus().status).toBe('ready');
  });

  it('keeps the model loaded when the choice cannot be saved', async () => {
    const { service, statuses } = createService({
      writeSelectedModelId: () => {
        throw new Error('the disk is full');
      },
    });

    await service.selectModel(ULTRA_ID);

    expect(service.getModelCatalog().activeModelId).toBe(ULTRA_ID);
    expect(statuses.some((status) => status.status === 'error')).toBe(false);
    expect(service.getStatus().status).toBe('ready');
  });

  it('publishes the error of a failed switch to the renderer', async () => {
    const { service, statuses } = createService({
      createRecognizer: (model: { id: string; modelName: string }) => {
        if (model.id === ULTRA_ID) {
          throw new Error('the model file is not a model');
        }
        return fakeAdapter(model);
      },
    });

    await service.prepare();
    await expect(service.selectModel(ULTRA_ID)).rejects.toThrow(/not a model/);

    const failure = statuses.find((status) => status.status === 'error');
    expect(failure?.modelId).toBe(ULTRA_ID);
    expect(failure?.message).toMatch(/not a model/);
  });

  it('ends with the first model active after a rapid switch back and forth', async () => {
    const written: string[] = [];
    const { service } = createService({
      writeSelectedModelId: (_userDataPath: string, modelId: string) => {
        written.push(modelId);
      },
    });

    await Promise.all([
      service.selectModel(ULTRA_ID),
      service.selectModel(MODEL_ID),
    ]);

    expect(service.getModelCatalog().activeModelId).toBe(MODEL_ID);
    expect(written[written.length - 1]).toBe(MODEL_ID);
  });

  it('keeps working after a switch was rejected', async () => {
    const { service } = createService();
    await service.prepare();

    await expect(service.selectModel('a-model-that-does-not-exist')).rejects.toThrow(
      /unknown model/i
    );

    const result = await service.transcribe(new Float32Array([0]).buffer);

    expect(result.metadata.modelId).toBe(MODEL_ID);
    expect(service.getModelCatalog().activeModelId).toBe(MODEL_ID);
  });

  it('settles the model that was active when another one is chosen', async () => {
    const { service } = createService();

    await service.prepare();
    await service.selectModel(ULTRA_ID);

    const catalog = service.getModelCatalog();
    const previous = catalog.models.find((entry) => entry.modelId === MODEL_ID);
    const active = catalog.models.find((entry) => entry.modelId === ULTRA_ID);

    expect(previous?.status).toBe('installed');
    expect(active?.status).toBe('ready');
  });

  it('ends the startup preparation and a switch with the new model ready', async () => {
    const { service, statuses } = createService();

    await service.prepare();
    await service.selectModel(ULTRA_ID);

    const last = statuses[statuses.length - 1];
    expect(last.status).toBe('ready');
    expect(last.modelId).toBe(ULTRA_ID);

    const catalog = service.getModelCatalog();
    const previous = catalog.models.find((entry) => entry.modelId === MODEL_ID);
    expect(previous?.status).toBe('installed');
  });

  it('never leaves a model in a transient state when it is not active', async () => {
    const { service } = createService();

    await service.prepare();
    await service.selectModel(ULTRA_ID);

    const transient = ['verifying', 'loading'];
    for (const entry of service.getModelCatalog().models) {
      if (entry.modelId === service.getModelCatalog().activeModelId) {
        continue;
      }
      expect(transient).not.toContain(entry.status);
    }
  });

  it('does not report the model that is already active as installed', async () => {
    const { service, statuses } = createService();

    await service.prepare();
    await service.selectModel(MODEL_ID);

    const published = statuses.map((status) => status.status);
    expect(published).not.toContain('installed');
    expect(published[published.length - 1]).toBe('ready');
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

const WHISPER_ID = 'whisper-small-int8';
const SAMPLES = new Float32Array(1600).buffer;

describe('the languages a model offers', () => {
  const choicesOf = (modelId: string) =>
    createService({ readSelectedModelId: () => modelId }).service.getLanguageChoices();

  it('offers auto, Spanish and English for Parakeet and Canary', () => {
    expect(choicesOf(MODEL_ID)).toEqual(['auto', 'es', 'en']);
    expect(choicesOf(ULTRA_ID)).toEqual(['auto', 'es', 'en']);
    expect(choicesOf('canary-180m-flash-int8')).toEqual(['auto', 'es', 'en']);
  });

  it('offers Catalan as well for Whisper', () => {
    expect(choicesOf(WHISPER_ID)).toEqual(['auto', 'es', 'en', 'ca']);
    expect(choicesOf('whisper-medium-int8')).toEqual(['auto', 'es', 'en', 'ca']);
  });

  it('never offers a language outside Spanish, English and Catalan', () => {
    expect(modelServiceModule.languageChoices({ languages: ['fr', 'de', 'ca', 'es'] })).toEqual([
      'auto',
      'es',
      'ca',
    ]);
    expect(modelServiceModule.languageChoices({ languages: ['fr'] })).toEqual(['auto']);
  });

  it('follows the model that is selected', async () => {
    const { service } = createService({ readSelectedModelId: () => WHISPER_ID });
    expect(service.getLanguageChoices()).toEqual(['auto', 'es', 'en', 'ca']);

    await service.selectModel(MODEL_ID);

    expect(service.getLanguageChoices()).toEqual(['auto', 'es', 'en']);
  });

  it('lists the choices of every model in the catalog', () => {
    const { service } = createService();
    const byId = Object.fromEntries(
      service.getModelCatalog().models.map((entry) => [entry.modelId, entry.languages])
    );

    expect(byId[MODEL_ID]).toEqual(['auto', 'es', 'en']);
    expect(byId[WHISPER_ID]).toEqual(['auto', 'es', 'en', 'ca']);
  });

  it('keeps a supported language and falls back to auto for an unsupported one', () => {
    const parakeet = { languages: ['es', 'en', 'fr'] };
    const whisper = { languages: ['es', 'en', 'ca'] };

    expect(modelServiceModule.reconcileLanguage(parakeet, 'es')).toEqual({ language: 'es', fellBack: false });
    expect(modelServiceModule.reconcileLanguage(parakeet, 'auto')).toEqual({ language: 'auto', fellBack: false });
    expect(modelServiceModule.reconcileLanguage(parakeet, 'ca')).toEqual({ language: 'auto', fellBack: true });
    expect(modelServiceModule.reconcileLanguage(whisper, 'ca')).toEqual({ language: 'ca', fellBack: false });
  });
});

describe('model service language and idle unload', () => {
  function selectedService(modelId: string, overrides: ServiceOverrides = {}) {
    const created: { id: string; language?: string; released: boolean }[] = [];
    const built = createService({
      readSelectedModelId: () => modelId,
      createRecognizer: (model, _directory, options) => {
        const entry = { id: model.id, language: options?.language, released: false };
        created.push(entry);
        return { ...fakeAdapter(model), release: () => (entry.released = true) };
      },
      ...overrides,
    });
    return { ...built, created };
  }

  it('loads the recognizer with the chosen language', async () => {
    const { service, created } = selectedService(WHISPER_ID, { initialLanguage: 'es' });

    await service.prepare();

    expect(created).toEqual([{ id: WHISPER_ID, language: 'es', released: false }]);
  });

  it('asks for detection when the language is auto, and when the model cannot do the language', async () => {
    const auto = selectedService(WHISPER_ID);
    await auto.service.prepare();
    expect(auto.created[0].language).toBe('auto');

    const transducer = selectedService(MODEL_ID, { initialLanguage: 'es' });
    await transducer.service.prepare();
    expect(transducer.created[0].language).toBe('auto');
    expect(transducer.service.languageFor('es')).toBe('auto');

    const canary = selectedService('canary-180m-flash-int8', { initialLanguage: 'ca' });
    await canary.service.prepare();
    expect(canary.created[0].language).toBe('auto');
  });

  it('reloads the recognizer when the language changes and the model takes a language', async () => {
    const { service, created, statuses } = selectedService(WHISPER_ID);
    await service.prepare();
    statuses.length = 0;

    const result = await service.setLanguage('en');

    expect(result).toEqual({ reloaded: true, effective: 'en' });
    expect(created.map((entry) => entry.language)).toEqual(['auto', 'en']);
    expect(created[0].released).toBe(true);
    expect(statuses.map((status) => status.status)).toEqual(['loading', 'ready']);
    expect(service.getLanguage()).toBe('en');
  });

  it('does not reload a model that ignores the language', async () => {
    const { service, created } = selectedService(MODEL_ID);
    await service.prepare();

    const result = await service.setLanguage('es');

    expect(result).toEqual({ reloaded: false, effective: 'auto' });
    expect(created).toHaveLength(1);
    expect(created[0].released).toBe(false);
    expect(service.getLanguage()).toBe('es');
  });

  it('does nothing when the language is the same', async () => {
    const { service, created } = selectedService(WHISPER_ID, { initialLanguage: 'es' });
    await service.prepare();

    expect(await service.setLanguage('es')).toEqual({ reloaded: false, effective: 'es' });
    expect(created).toHaveLength(1);
  });

  it('keeps the new language for the next load when nothing is loaded', async () => {
    const { service, created } = selectedService(WHISPER_ID);
    await service.prepare();
    await service.unload();

    expect(await service.setLanguage('en')).toEqual({ reloaded: false, effective: 'en' });
    await service.transcribe(SAMPLES);

    expect(created.map((entry) => entry.language)).toEqual(['auto', 'en']);
  });

  it('reports a recognizer that cannot be reloaded for the new language', async () => {
    let calls = 0;
    const { service, statuses } = selectedService(WHISPER_ID, {
      createRecognizer: (model) => {
        calls += 1;
        if (calls > 1) throw new Error('the language failed');
        return fakeAdapter(model);
      },
    });
    await service.prepare();

    await expect(service.setLanguage('en')).rejects.toThrow(/language failed/);
    expect(statuses[statuses.length - 1].status).toBe('error');
  });

  it('unloads the recognizer, stays ready, and reloads with the loading status on the next use', async () => {
    const { service, created, statuses } = selectedService(MODEL_ID);
    await service.prepare();
    expect(service.isLoaded()).toBe(true);

    expect(await service.unload()).toBe(true);
    expect(service.isLoaded()).toBe(false);
    expect(created[0].released).toBe(true);
    expect(service.getStatus().status).toBe('ready');

    statuses.length = 0;
    const result = await service.transcribe(SAMPLES);

    expect(result.text).toBe(`text from ${MODEL_ID}`);
    expect(statuses.map((status) => status.status)).toEqual(['loading', 'ready']);
    expect(created).toHaveLength(2);
    expect(service.isLoaded()).toBe(true);
  });

  it('answers false when there is nothing to unload', async () => {
    const { service } = selectedService(MODEL_ID);
    expect(await service.unload()).toBe(false);
  });

  it('does not touch the status when a loaded model transcribes', async () => {
    const { service, statuses } = selectedService(MODEL_ID);
    await service.prepare();
    statuses.length = 0;

    await service.transcribe(SAMPLES);

    expect(statuses).toEqual([]);
  });

  it('ends in an error when the reload after an unload fails', async () => {
    let calls = 0;
    const { service, statuses } = selectedService(MODEL_ID, {
      createRecognizer: (model) => {
        calls += 1;
        if (calls > 1) throw new Error('out of memory');
        return fakeAdapter(model);
      },
    });
    await service.prepare();
    await service.unload();

    await expect(service.transcribe(SAMPLES)).rejects.toThrow(/out of memory/);
    expect(statuses[statuses.length - 1]).toMatchObject({ status: 'error', message: 'out of memory' });
  });
});
