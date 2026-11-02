'use strict';

/**
 * The local models the desktop app can run.
 *
 * Every entry holds what is needed to install a model and to load it: the
 * download source, the size and the digest of each runtime file, the license
 * and the recognizer configuration. The rest of the main process reads these
 * values instead of repeating them.
 */

const DEFAULT_MODEL_ID = 'parakeet-tdt-0.6b-v3-int8';

/** Official model releases of the sherpa-onnx project. */
const RELEASE_URL =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/';

const V3_ARCHIVE_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const NEMOTRON_ARCHIVE_NAME =
  'sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11';

/** The Ultra conversion, pinned to one revision so the bytes never change. */
const ULTRA_REPOSITORY = 'tpmaerk/parakeet-ultra-sherpa-onnx-int8';
const ULTRA_REVISION = 'b86784a3a5356cbd126f710b61cd90c5fe5898f1';
const ULTRA_BASE_URL = `https://huggingface.co/${ULTRA_REPOSITORY}/resolve/${ULTRA_REVISION}`;

/**
 * Smallest size a runtime file can have and still be the real one.
 *
 * The check is far cheaper than hashing the file, so it runs first and
 * catches a truncated download.
 */
const MIN_BYTES = {
  encoder: 100 * 1024 * 1024,
  decoder: 1024 * 1024,
  joiner: 1024 * 1024,
  tokens: 10 * 1024,
};

const CC_BY_4_0 = {
  id: 'CC-BY-4.0',
  name: 'Creative Commons Attribution 4.0 International',
  url: 'https://creativecommons.org/licenses/by/4.0/',
};

const OPENMDW_1_1 = {
  id: 'OpenMDW-1.1',
  name: 'Open Model, Data, and Software License 1.1',
  url: 'https://openmdw.ai/license/1-1/',
};

/**
 * The files a transducer model needs, with the size and the digest that
 * identify them.
 *
 * `url` is filled only for the models that are downloaded file by file; the
 * models that arrive as an archive take their files from the archive.
 */
function runtimeFiles(specs, baseUrl = null) {
  return specs.map((spec) => ({
    role: spec.role,
    name: spec.name,
    bytes: spec.bytes,
    sha256: spec.sha256,
    minBytes: MIN_BYTES[spec.role],
    url: baseUrl ? `${baseUrl}/${spec.name}` : null,
  }));
}

/**
 * How a streaming model is fed.
 *
 * `chunkMs` is the size of the audio pushed into the stream and `language`
 * the per-stream language option. The offline models transcribe a whole
 * recording at once, so they have no streaming settings.
 */
function streamingSettings(settings = null) {
  return settings ? { ...settings } : null;
}

function totalBytesOf(files) {
  return files.reduce((total, file) => total + file.bytes, 0);
}

const V3_FILES = runtimeFiles([
  {
    role: 'encoder',
    name: 'encoder.int8.onnx',
    bytes: 652184281,
    sha256: 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247',
  },
  {
    role: 'decoder',
    name: 'decoder.int8.onnx',
    bytes: 11845275,
    sha256: '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e',
  },
  {
    role: 'joiner',
    name: 'joiner.int8.onnx',
    bytes: 6355277,
    sha256: '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3',
  },
  {
    role: 'tokens',
    name: 'tokens.txt',
    bytes: 93939,
    sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
  },
]);

const ULTRA_FILES = runtimeFiles(
  [
    {
      role: 'encoder',
      name: 'encoder.int8.onnx',
      bytes: 652282347,
      sha256: 'f4d06712d32431b1718eceba2153c314ac4425e8fe708a3534f5e56c5ad53697',
    },
    {
      role: 'decoder',
      name: 'decoder.int8.onnx',
      bytes: 11845275,
      sha256: '94373c6405c8149d1c9d1e9862514e0e3e88dab1c7de18fac9d5df9c6ba5efdd',
    },
    {
      role: 'joiner',
      name: 'joiner.int8.onnx',
      bytes: 6355277,
      sha256: '8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2',
    },
    {
      role: 'tokens',
      name: 'tokens.txt',
      bytes: 93939,
      sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
    },
  ],
  ULTRA_BASE_URL
);

const NEMOTRON_FILES = runtimeFiles([
  {
    role: 'encoder',
    name: 'encoder.int8.onnx',
    bytes: 657601403,
    sha256: '012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68',
  },
  {
    role: 'decoder',
    name: 'decoder.int8.onnx',
    bytes: 14978075,
    sha256: '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0',
  },
  {
    role: 'joiner',
    name: 'joiner.int8.onnx',
    bytes: 9504438,
    sha256: '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce',
  },
  {
    role: 'tokens',
    name: 'tokens.txt',
    bytes: 131440,
    sha256: '729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a',
  },
]);

const MODELS = [
  {
    id: 'parakeet-tdt-0.6b-v3-int8',
    displayName: 'NVIDIA Parakeet TDT 0.6B v3 (int8)',
    modelName: V3_ARCHIVE_NAME,
    kind: 'offline',
    directoryName: V3_ARCHIVE_NAME,
    source: {
      type: 'archive',
      url: `${RELEASE_URL}${V3_ARCHIVE_NAME}.tar.bz2`,
      bytes: 487170055,
      // The digest of the official tarball was never computed: the archive is
      // not kept on disk and hashing it costs another 487 MB download. The
      // per-file digests are the integrity anchor of this model.
      sha256: null,
    },
    files: V3_FILES,
    totalBytes: totalBytesOf(V3_FILES),
    license: {
      ...CC_BY_4_0,
      attribution: 'NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3)',
    },
    recognizer: {
      type: 'offline',
      modelType: 'nemo_transducer',
      featureDim: 80,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
    },
  },
  {
    id: 'parakeet-ultra-int8',
    displayName: 'Moondream Parakeet Ultra (int8)',
    modelName: 'parakeet-ultra-int8',
    kind: 'offline',
    directoryName: `parakeet-ultra-int8-tpmaerk-${ULTRA_REVISION}`,
    source: {
      type: 'files',
      repository: ULTRA_REPOSITORY,
      revision: ULTRA_REVISION,
      baseUrl: ULTRA_BASE_URL,
    },
    files: ULTRA_FILES,
    totalBytes: totalBytesOf(ULTRA_FILES),
    license: {
      ...CC_BY_4_0,
      attribution:
        'NVIDIA Parakeet TDT 0.6B v3 (nvidia/parakeet-tdt-0.6b-v3) fine-tuned by ' +
        'Moondream (moondream/parakeet-ultra), converted to int8 by tpmaerk',
    },
    recognizer: {
      type: 'offline',
      modelType: 'nemo_transducer',
      featureDim: 128,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
    },
  },
  {
    id: 'nemotron-3.5-streaming-560ms-int8',
    displayName: 'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (int8)',
    modelName: NEMOTRON_ARCHIVE_NAME,
    kind: 'streaming',
    directoryName: NEMOTRON_ARCHIVE_NAME,
    source: {
      type: 'archive',
      url: `${RELEASE_URL}${NEMOTRON_ARCHIVE_NAME}.tar.bz2`,
      bytes: 475271763,
      sha256: 'c6bf5e0df765f9d5b43bc9e0536d4b4b3e7d40bdf5ecf13e45f134c51c05ae3a',
    },
    files: NEMOTRON_FILES,
    totalBytes: totalBytesOf(NEMOTRON_FILES),
    license: {
      ...OPENMDW_1_1,
      attribution: 'NVIDIA Nemotron 3.5 ASR Streaming 0.6B (nvidia/nemotron-3.5-asr-streaming-0.6b)',
    },
    recognizer: {
      type: 'online',
      modelType: 'nemo_transducer',
      featureDim: 128,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings({ chunkMs: 100, language: 'es' }),
    },
  },
];

/** Freezes the catalog and everything inside it. */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

const MODEL_CATALOG = deepFreeze(MODELS);

/** Every model the app knows, in the order they are offered. */
function listModels() {
  return MODEL_CATALOG;
}

/** One model by its id, or nothing when the id is unknown. */
function getModelById(id) {
  return MODEL_CATALOG.find((model) => model.id === id);
}

/** The model the app runs until the user picks another one. */
function getDefaultModel() {
  const defaultModel = getModelById(DEFAULT_MODEL_ID);
  if (!defaultModel) {
    throw new Error(`The catalog has no default model (${DEFAULT_MODEL_ID}).`);
  }
  return defaultModel;
}

module.exports = {
  DEFAULT_MODEL_ID,
  MODEL_CATALOG,
  getDefaultModel,
  getModelById,
  listModels,
};
