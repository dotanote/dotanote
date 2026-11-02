import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

type ModelKind = 'offline' | 'streaming';

interface RuntimeFile {
  role: string;
  name: string;
  bytes: number;
  sha256: string;
  minBytes: number;
  url: string | null;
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

type ModelSource = ArchiveSource | FileSource;

interface ModelLicense {
  id: string;
  name: string;
  url: string;
  attribution: string;
}

interface RecognizerConfig {
  type: 'offline' | 'online';
  modelType: string;
  featureDim: number;
  sampleRate: number;
  decodingMethod: string;
  provider: string;
  streaming: { chunkMs: number; language: string } | null;
}

interface CatalogModel {
  id: string;
  displayName: string;
  modelName: string;
  kind: ModelKind;
  directoryName: string;
  source: ModelSource;
  files: RuntimeFile[];
  totalBytes: number;
  license: ModelLicense;
  recognizer: RecognizerConfig;
}

interface ModelCatalogModule {
  DEFAULT_MODEL_ID: string;
  MODEL_CATALOG: CatalogModel[];
  listModels(): CatalogModel[];
  getModelById(id: string): CatalogModel | undefined;
  getDefaultModel(): CatalogModel;
}

interface ModelFilesModule {
  MODEL_ARCHIVE_URL: string;
  MODEL_DIRECTORY_NAME: string;
  REQUIRED_MODEL_FILES: { name: string; minBytes: number }[];
}

const catalog = require('../../electron/model-catalog.cjs') as ModelCatalogModule;
const modelFiles = require('../../electron/model-files.cjs') as ModelFilesModule;

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

const ULTRA_REVISION = 'b86784a3a5356cbd126f710b61cd90c5fe5898f1';

/** A model that the catalog is expected to have. */
function model(id: string): CatalogModel {
  const found = catalog.getModelById(id);
  if (!found) {
    throw new Error(`The catalog has no model with id ${id}.`);
  }
  return found;
}

/** The archive a model is downloaded from. */
function archiveUrl(entry: CatalogModel): string {
  const source = entry.source;
  if (source.type !== 'archive') {
    throw new Error(`${entry.id} is not downloaded from an archive.`);
  }
  return source.url;
}

describe('model catalog', () => {
  it('lists the three local models', () => {
    expect(catalog.listModels().map((entry) => entry.id)).toEqual([
      V3_ID,
      ULTRA_ID,
      NEMOTRON_ID,
    ]);
  });

  it('gives every model its own id', () => {
    const ids = catalog.listModels().map((entry) => entry.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('separates the offline models from the streaming one', () => {
    expect(model(V3_ID).kind).toBe('offline');
    expect(model(ULTRA_ID).kind).toBe('offline');
    expect(model(NEMOTRON_ID).kind).toBe('streaming');
  });

  it('gives every runtime file a size and a digest', () => {
    for (const entry of catalog.listModels()) {
      expect(entry.files.length).toBeGreaterThan(0);

      for (const file of entry.files) {
        expect(file.bytes).toBeGreaterThan(0);
        expect(file.sha256).toMatch(SHA256_PATTERN);
      }
    }
  });

  it('totals the runtime files of every model', () => {
    for (const entry of catalog.listModels()) {
      const sum = entry.files.reduce((total, file) => total + file.bytes, 0);

      expect(entry.totalBytes).toBe(sum);
    }
  });

  it('pins the Ultra files to one Hugging Face revision', () => {
    const ultra = model(ULTRA_ID);
    const source = ultra.source;

    expect(source.type).toBe('files');
    if (source.type !== 'files') {
      throw new Error('The Ultra model must be downloaded file by file.');
    }

    expect(source.revision).toBe(ULTRA_REVISION);
    expect(source.baseUrl).toContain(ULTRA_REVISION);

    for (const file of ultra.files) {
      expect(file.url).not.toBeNull();
      expect(file.url).toContain(ULTRA_REVISION);
    }
  });

  it('downloads Parakeet v3 and Nemotron from the official release', () => {
    expect(archiveUrl(model(V3_ID))).toContain(
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'
    );
    expect(archiveUrl(model(NEMOTRON_ID))).toContain(
      'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'
    );
  });

  it('runs Parakeet v3 by default', () => {
    expect(catalog.DEFAULT_MODEL_ID).toBe(V3_ID);
    expect(catalog.getDefaultModel().id).toBe(V3_ID);
  });

  it('returns nothing for an unknown id', () => {
    expect(catalog.getModelById('parakeet-does-not-exist')).toBeUndefined();
    expect(catalog.getModelById('')).toBeUndefined();
  });

  it('freezes the catalog data', () => {
    const models = catalog.listModels();

    expect(Object.isFrozen(models)).toBe(true);

    for (const entry of models) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.source)).toBe(true);
      expect(Object.isFrozen(entry.license)).toBe(true);
      expect(Object.isFrozen(entry.recognizer)).toBe(true);
      expect(Object.isFrozen(entry.files)).toBe(true);

      for (const file of entry.files) {
        expect(Object.isFrozen(file)).toBe(true);
      }
    }

    expect(() => {
      models.push(model(ULTRA_ID));
    }).toThrow();
    expect(() => {
      model(V3_ID).displayName = 'another name';
    }).toThrow();
  });
});

describe('model catalog and the product code', () => {
  it('takes the Parakeet v3 constants of the main process from the catalog', () => {
    const v3 = model(V3_ID);

    expect(modelFiles.MODEL_ARCHIVE_URL).toBe(archiveUrl(v3));
    expect(modelFiles.MODEL_DIRECTORY_NAME).toBe(v3.directoryName);
    expect(modelFiles.REQUIRED_MODEL_FILES.map((file) => file.name)).toEqual(
      v3.files.map((file) => file.name)
    );
  });

  it('keeps the recognizer configuration of each model in the catalog', () => {
    expect(model(V3_ID).recognizer.type).toBe('offline');
    expect(model(V3_ID).recognizer.modelType).toBe('nemo_transducer');
    expect(model(V3_ID).recognizer.featureDim).toBe(80);
    expect(model(ULTRA_ID).recognizer.type).toBe('offline');
    expect(model(ULTRA_ID).recognizer.modelType).toBe('nemo_transducer');
    expect(model(NEMOTRON_ID).recognizer.type).toBe('online');
  });

  it('tells the streaming model how it has to be fed', () => {
    expect(model(V3_ID).recognizer.streaming).toBeNull();
    expect(model(ULTRA_ID).recognizer.streaming).toBeNull();

    const streaming = model(NEMOTRON_ID).recognizer.streaming;
    expect(streaming).not.toBeNull();
    expect(streaming?.chunkMs).toBeGreaterThan(0);
    expect(streaming?.language).toBe('es');
  });

  it('names the license of every model', () => {
    expect(model(V3_ID).license.id).toBe('CC-BY-4.0');
    expect(model(V3_ID).license.attribution).toContain('NVIDIA');
    expect(model(ULTRA_ID).license.id).toBe('CC-BY-4.0');
    expect(model(ULTRA_ID).license.attribution).toContain('Moondream');
    expect(model(NEMOTRON_ID).license.id).toBe('OpenMDW-1.1');
    expect(model(NEMOTRON_ID).license.attribution).toContain('NVIDIA');
  });
});
