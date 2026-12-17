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
    defaultLanguage?: string;
  };
  languages: string[];
}

interface RecognizerModule {
  buildRecognizerConfig(
    model: CatalogModel,
    modelDirectory: string,
    options?: { numThreads?: number; language?: string }
  ): RecognizerConfig;
  createRecognizer(
    model: CatalogModel,
    modelDirectory: string,
    options?: { numThreads?: number; sherpa?: unknown; language?: string }
  ): {
    modelId: string;
    modelName: string;
    kind: string;
    transcribe(samples: Float32Array): string;
    release(): void;
  };
  supportsModel(model: CatalogModel): boolean;
  canSelectModel(model: CatalogModel): boolean;
  copySamplesToLocalBuffer(source: ArrayBuffer | Float32Array): Float32Array;
  PROVIDER_NAME: string;
  NUM_THREADS: number;
  sherpaVersion: string;
}

interface FakeStream {
  accepted: { sampleRate: number; length: number }[];
  options: Record<string, string>;
  finished: boolean;
  acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void;
  inputFinished(): void;
  setOption(key: string, value: string): void;
}

interface FakeSherpa {
  module: { OnlineRecognizer: unknown };
  streams: FakeStream[];
  decodes: number;
}

/** A sherpa-onnx stand-in that records what the adapter does with it. */
function createFakeSherpa(): FakeSherpa {
  const streams: FakeStream[] = [];
  const fake = { module: {} as { OnlineRecognizer: unknown }, streams, decodes: 0 };

  class FakeOnlineRecognizer {
    createStream() {
      const stream: FakeStream = {
        accepted: [],
        options: {},
        finished: false,
        acceptWaveform(input: { sampleRate: number; samples: Float32Array }) {
          stream.accepted.push({ sampleRate: input.sampleRate, length: input.samples.length });
        },
        inputFinished() {
          stream.finished = true;
        },
        setOption(key: string, value: string) {
          stream.options[key] = value;
        },
      };
      streams.push(stream);
      return stream;
    }

    isReady() {
      return fake.decodes < 2;
    }

    decode() {
      fake.decodes += 1;
    }

    getResult() {
      return { text: 'hola desde el modelo en streaming' };
    }
  }

  fake.module = { OnlineRecognizer: FakeOnlineRecognizer };

  return fake;
}

const recognizer = require('../../electron/recognizer.cjs') as RecognizerModule;
const catalog = require('../../electron/model-catalog.cjs') as {
  getModelById(id: string): CatalogModel | undefined;
};

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';
const WHISPER_SMALL_ID = 'whisper-small-int8';
const WHISPER_TURBO_ID = 'whisper-large-v3-turbo-int8';
const WHISPER_MEDIUM_ID = 'whisper-medium-int8';
const CANARY_ID = 'canary-180m-flash-int8';

interface OfflineLanguageConfig {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: {
    whisper?: { encoder: string; decoder: string; language: string; task: string };
    canary?: {
      encoder: string;
      decoder: string;
      srcLang: string;
      tgtLang: string;
      usePnc: number;
    };
    transducer?: unknown;
    modelType?: string;
    tokens: string;
    numThreads: number;
    provider: string;
  };
  decodingMethod: string;
}

function languageConfig(id: string, language?: string): OfflineLanguageConfig {
  const config: unknown = recognizer.buildRecognizerConfig(model(id), '/models/x', { language });
  return config as OfflineLanguageConfig;
}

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

  it('runs the streaming model', () => {
    expect(recognizer.supportsModel(model(NEMOTRON_ID))).toBe(true);
  });

  it('does not offer the streaming model in the settings', () => {
    expect(recognizer.canSelectModel(model(V3_ID))).toBe(true);
    expect(recognizer.canSelectModel(model(ULTRA_ID))).toBe(true);
    expect(recognizer.canSelectModel(model(NEMOTRON_ID))).toBe(false);
  });
});

describe('streaming recognizer', () => {
  it('builds the configuration of the streaming model from the catalog', () => {
    const config = recognizer.buildRecognizerConfig(model(NEMOTRON_ID), '/models/nemotron');

    expect(config.featConfig).toEqual({ sampleRate: 16000, featureDim: 128 });
    expect(config.modelConfig.modelType).toBe('nemo_transducer');
    expect(config.modelConfig.numThreads).toBe(4);
    expect(config.decodingMethod).toBe('greedy_search');
  });

  it('sets the language of the stream from the catalog', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    adapter.transcribe(new Float32Array(3200));

    expect(fake.streams[0].options.language).toBe('es');
  });

  it('feeds the audio in chunks of the size the catalog asks for', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    // 100 ms at 16 kHz is 1600 samples.
    adapter.transcribe(new Float32Array(4000));

    const lengths = fake.streams[0].accepted.map((entry) => entry.length);
    expect(lengths.slice(0, 3)).toEqual([1600, 1600, 800]);
  });

  it('appends the tail padding before it finishes the stream', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    adapter.transcribe(new Float32Array(1600));

    const accepted = fake.streams[0].accepted;
    const last = accepted[accepted.length - 1];

    expect(last.length).toBe(Math.round((16000 * 1120) / 1000));
    expect(fake.streams[0].finished).toBe(true);
  });

  it('decodes while the recognizer is ready and reads the result', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    const text = adapter.transcribe(new Float32Array(1600));

    expect(fake.decodes).toBe(2);
    expect(text).toBe('hola desde el modelo en streaming');
  });

  it('releases the streaming recognizer', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    adapter.release();

    expect(() => adapter.transcribe(new Float32Array(1600))).toThrow(/released/i);
  });

  it('gives every recording its own stream', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
    });

    adapter.transcribe(new Float32Array(1600));
    adapter.transcribe(new Float32Array(1600));

    expect(fake.streams).toHaveLength(2);
    expect(fake.streams[0].accepted.length).toBeGreaterThan(0);
    expect(fake.streams[1].accepted.length).toBeGreaterThan(0);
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

describe('Whisper configuration', () => {
  it('points Whisper at its encoder, decoder and tokens', () => {
    const config = languageConfig(WHISPER_SMALL_ID, 'es');
    const dir = '/models/x';

    expect(config.modelConfig.whisper).toEqual({
      encoder: `${dir}/small-encoder.int8.onnx`,
      decoder: `${dir}/small-decoder.int8.onnx`,
      language: 'es',
      task: 'transcribe',
    });
    expect(config.modelConfig.tokens).toBe(`${dir}/small-tokens.txt`);
    expect(config.modelConfig.transducer).toBeUndefined();
    expect(config.modelConfig.modelType).toBeUndefined();
    expect(config.modelConfig.numThreads).toBe(4);
    expect(config.featConfig).toEqual({ sampleRate: 16000, featureDim: 80 });
  });

  it('uses the 128 mel bins of Large v3 Turbo', () => {
    expect(languageConfig(WHISPER_TURBO_ID).featConfig.featureDim).toBe(128);
  });

  it.each([['en'], ['ca'], ['ES']])('passes the language %s to Whisper', (language) => {
    expect(languageConfig(WHISPER_MEDIUM_ID, language).modelConfig.whisper?.language).toBe(
      language.toLowerCase()
    );
  });

  it.each([[undefined], ['auto'], ['']])('lets Whisper detect the language for %j', (language) => {
    expect(languageConfig(WHISPER_SMALL_ID, language).modelConfig.whisper?.language).toBe('');
  });

  it('refuses a language Whisper does not know', () => {
    expect(() => languageConfig(WHISPER_SMALL_ID, 'xx')).toThrow(/does not support the language "xx"/);
  });
});

describe('Canary configuration', () => {
  it('points Canary at its encoder, decoder and tokens', () => {
    const config = languageConfig(CANARY_ID, 'es');

    expect(config.modelConfig.canary).toEqual({
      encoder: '/models/x/encoder.int8.onnx',
      decoder: '/models/x/decoder.int8.onnx',
      srcLang: 'es',
      tgtLang: 'es',
      usePnc: 1,
    });
    expect(config.modelConfig.tokens).toBe('/models/x/tokens.txt');
    expect(config.modelConfig.whisper).toBeUndefined();
    expect(config.featConfig.featureDim).toBe(128);
  });

  it.each([[undefined], ['auto']])('falls back to the default language for %j', (language) => {
    const canary = languageConfig(CANARY_ID, language).modelConfig.canary;

    expect(canary?.srcLang).toBe('en');
    expect(canary?.tgtLang).toBe('en');
  });

  it('refuses Catalan, which Canary cannot transcribe', () => {
    expect(() => languageConfig(CANARY_ID, 'ca')).toThrow(/does not support the language "ca"/);
  });
});

describe('language option on the other models', () => {
  it('ignores the language on the transducers', () => {
    for (const id of [V3_ID, ULTRA_ID]) {
      const without = recognizer.buildRecognizerConfig(model(id), '/models/x');
      const withLanguage = recognizer.buildRecognizerConfig(model(id), '/models/x', {
        language: 'ca',
      });

      expect(withLanguage).toEqual(without);
    }
  });

  it('runs Whisper and Canary through the offline adapter', () => {
    for (const id of [WHISPER_SMALL_ID, WHISPER_TURBO_ID, WHISPER_MEDIUM_ID, CANARY_ID]) {
      expect(recognizer.supportsModel(model(id))).toBe(true);
      expect(recognizer.canSelectModel(model(id))).toBe(true);
    }
  });

  it('hands the language to the streaming model instead of the catalog default', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
      language: 'en',
    });

    adapter.transcribe(new Float32Array(1600));

    expect(fake.streams[0].options.language).toBe('en');
  });

  it('passes auto through to the streaming model', () => {
    const fake = createFakeSherpa();
    const adapter = recognizer.createRecognizer(model(NEMOTRON_ID), '/models/nemotron', {
      sherpa: fake.module,
      language: 'auto',
    });

    adapter.transcribe(new Float32Array(1600));

    expect(fake.streams[0].options.language).toBe('auto');
  });
});
