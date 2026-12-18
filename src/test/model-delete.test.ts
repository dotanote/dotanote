import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

interface CatalogEntry {
  modelId: string;
  status: string;
}

interface Catalog {
  activeModelId: string;
  models: CatalogEntry[];
}

interface ModelService {
  prepare(): Promise<void>;
  getModelCatalog(): Catalog;
  deleteModel(modelId: string): Promise<Catalog>;
}

const { createModelService } = require('../../electron/model-service.cjs') as {
  createModelService: (options: Record<string, unknown>) => ModelService;
};
const { listModels } = require('../../electron/model-catalog.cjs') as {
  listModels: () => { id: string; directoryName: string }[];
};

const ACTIVE_ID = 'parakeet-tdt-0.6b-v3-int8';
const OTHER_ID = 'parakeet-ultra-int8';

let userData: string;

function directoryOf(modelId: string): string {
  const model = listModels().find((entry) => entry.id === modelId);
  if (!model) throw new Error(`unknown model ${modelId}`);
  return join(userData, 'models', model.directoryName);
}

/** A model folder the service reads as installed: its marker names the model. */
function installOnDisk(modelId: string) {
  const directory = directoryOf(modelId);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'weights.bin'), 'weights');
  writeFileSync(
    join(directory, '.dotanote-verification.json'),
    JSON.stringify({ modelId, files: [] })
  );
}

function createService(envOverride?: string, selectedId = ACTIVE_ID) {
  return createModelService({
    getUserDataPath: () => userData,
    envOverride,
    installModel: () => Promise.resolve({ ok: true, files: [], missing: [], hashed: 0 }),
    createRecognizer: (model: { id: string; modelName: string }) => ({
      modelId: model.id,
      modelName: model.modelName,
      kind: 'offline',
      transcribe: () => '',
      release: () => undefined,
    }),
    readSelectedModelId: () => selectedId,
    writeSelectedModelId: () => undefined,
    verifyModel: () =>
      Promise.resolve({ ok: true, files: [], missing: [], markerUsed: true, hashed: 0 }),
  });
}

function statusOf(catalog: Catalog, modelId: string): string | undefined {
  return catalog.models.find((entry) => entry.modelId === modelId)?.status;
}

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'dotanote-delete-'));
});

afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

describe('deleting an installed model', () => {
  it('removes the folder of that model and reports it as not installed', async () => {
    installOnDisk(OTHER_ID);
    const service = createService();
    await service.prepare();
    expect(statusOf(service.getModelCatalog(), OTHER_ID)).toBe('installed');

    const catalog = await service.deleteModel(OTHER_ID);

    expect(existsSync(directoryOf(OTHER_ID))).toBe(false);
    expect(statusOf(catalog, OTHER_ID)).toBe('not-installed');
  });

  it('leaves the folder of every other model alone', async () => {
    installOnDisk(OTHER_ID);
    installOnDisk(ACTIVE_ID);
    const service = createService();
    await service.prepare();

    await service.deleteModel(OTHER_ID);

    expect(existsSync(directoryOf(ACTIVE_ID))).toBe(true);
    expect(existsSync(join(userData, 'models'))).toBe(true);
  });

  it('refuses the active model and keeps its files', async () => {
    installOnDisk(ACTIVE_ID);
    const service = createService();
    await service.prepare();

    await expect(service.deleteModel(ACTIVE_ID)).rejects.toThrow(
      'The model in use cannot be deleted.'
    );
    expect(existsSync(directoryOf(ACTIVE_ID))).toBe(true);
  });

  it('refuses an id the catalog does not know', async () => {
    const service = createService();
    await service.prepare();

    await expect(service.deleteModel('../../etc')).rejects.toThrow('Unknown model: ../../etc.');
    expect(existsSync(userData)).toBe(true);
  });

  it('never touches the folder of a developer override', async () => {
    const override = mkdtempSync(join(tmpdir(), 'dotanote-override-'));
    try {
      writeFileSync(join(override, 'encoder.int8.onnx'), 'weights');
      const service = createService(override, OTHER_ID);
      await service.prepare();

      await service.deleteModel(ACTIVE_ID);

      expect(existsSync(join(override, 'encoder.int8.onnx'))).toBe(true);
    } finally {
      rmSync(override, { recursive: true, force: true });
    }
  });

  it('is a no-op for a model that is not on disk', async () => {
    const service = createService();
    await service.prepare();

    const catalog = await service.deleteModel(OTHER_ID);

    expect(statusOf(catalog, OTHER_ID)).toBe('not-installed');
  });
});
