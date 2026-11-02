import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface RecognizerConfig {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: {
    transducer: { encoder: string; decoder: string; joiner: string };
    tokens: string;
    numThreads: number;
    provider: string;
    modelType: string;
  };
  decodingMethod: string;
}

interface CatalogModel {
  id: string;
  displayName: string;
  modelName: string;
  kind: 'offline' | 'streaming';
  directoryName: string;
  files: { role: string; name: string; bytes: number; sha256: string; url: string | null }[];
  recognizer: {
    type: 'offline' | 'online';
    modelType: string;
    featureDim: number;
    sampleRate: number;
    decodingMethod: string;
    provider: string;
  };
}

interface RecognizerModule {
  buildRecognizerConfig(
    model: CatalogModel,
    modelDirectory: string,
    options?: { numThreads?: number }
  ): RecognizerConfig;
  createRecognizer(
    model: CatalogModel,
    modelDirectory: string,
    options?: { numThreads?: number }
  ): unknown;
  supportsModel(model: CatalogModel): boolean;
  copySamplesToLocalBuffer(source: ArrayBuffer | Float32Array): Float32Array;
  PROVIDER_NAME: string;
  NUM_THREADS: number;
  sherpaVersion: string;
}

const recognizer = require('../../electron/recognizer.cjs') as RecognizerModule;
const catalog = require('../../electron/model-catalog.cjs') as {
  getModelById(id: string): CatalogModel | undefined;
};

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

function model(id: string): CatalogModel {
  const found = catalog.getModelById(id);
  if (!found) {
    throw new Error(`The catalog has no model with id ${id}.`);
  }
  return found;
}

describe('recognizer configuration', () => {
  it('builds the configuration of Parakeet v3 from the catalog', () => {
    const config = recognizer.buildRecognizerConfig(model(V3_ID), '/models/v3');

    expect(config.featConfig).toEqual({ sampleRate: 16000, featureDim: 80 });
    expect(config.modelConfig.modelType).toBe('nemo_transducer');
    expect(config.modelConfig.numThreads).toBe(4);
    expect(config.decodingMethod).toBe('greedy_search');
    expect(config.modelConfig.provider).toBe('cpu');
    expect(config.modelConfig.tokens).toBe('/models/v3/tokens.txt');
    expect(config.modelConfig.transducer.encoder).toBe('/models/v3/encoder.int8.onnx');
    expect(config.modelConfig.transducer.decoder).toBe('/models/v3/decoder.int8.onnx');
    expect(config.modelConfig.transducer.joiner).toBe('/models/v3/joiner.int8.onnx');
  });

  it('builds the configuration of Parakeet Ultra from the catalog', () => {
    const config = recognizer.buildRecognizerConfig(model(ULTRA_ID), '/models/ultra');

    expect(config.featConfig).toEqual({ sampleRate: 16000, featureDim: 128 });
    expect(config.modelConfig.modelType).toBe('nemo_transducer');
    expect(config.modelConfig.numThreads).toBe(4);
    expect(config.decodingMethod).toBe('greedy_search');
    expect(config.modelConfig.tokens).toBe('/models/ultra/tokens.txt');
  });

  it('takes the number of threads from the caller when it is given', () => {
    const config = recognizer.buildRecognizerConfig(model(V3_ID), '/models/v3', { numThreads: 2 });

    expect(config.modelConfig.numThreads).toBe(2);
  });
});

describe('recognizer support', () => {
  it('runs the offline models', () => {
    expect(recognizer.supportsModel(model(V3_ID))).toBe(true);
    expect(recognizer.supportsModel(model(ULTRA_ID))).toBe(true);
  });

  it('does not run the streaming model yet', () => {
    expect(recognizer.supportsModel(model(NEMOTRON_ID))).toBe(false);
  });

  it('refuses a streaming model with a clear error', () => {
    expect(() => recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron')).toThrow(
      /not supported yet/i
    );
  });
});

describe('sample buffer', () => {
  it('copies the samples into a buffer this process owns', () => {
    const source = new Float32Array([0.1, 0.2, 0.3]);

    const copy = recognizer.copySamplesToLocalBuffer(source.buffer);

    expect(copy).toBeInstanceOf(Float32Array);
    expect(Array.from(copy)).toEqual(Array.from(new Float32Array([0.1, 0.2, 0.3])));
    expect(copy.buffer).not.toBe(source.buffer);
  });
});
