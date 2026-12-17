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

const CC_BY_4_0 = {
  id: 'CC-BY-4.0',
  name: 'Creative Commons Attribution 4.0 International',
  url: 'https://creativecommons.org/licenses/by/4.0/',
};

const MIT = {
  id: 'MIT',
  name: 'MIT License',
  url: 'https://opensource.org/license/mit',
};

const OPENMDW_1_1 = {
  id: 'OpenMDW-1.1',
  name: 'Open Model, Data, and Software License 1.1',
  url: 'https://openmdw.ai/license/1-1/',
};

/**
 * The sherpa-onnx int8 exports of Whisper and Canary, converted and published
 * by the sherpa-onnx author. Each one is pinned to a revision.
 */
function huggingFaceSource(repository, revision) {
  return {
    type: 'files',
    repository,
    revision,
    baseUrl: `https://huggingface.co/${repository}/resolve/${revision}`,
  };
}

/** Language codes Whisper understands. */
const WHISPER_LANGUAGES = [
  'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv', 'it',
  'id', 'hi', 'fi', 'vi', 'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no', 'th', 'ur',
  'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk', 'te', 'fa', 'lv', 'bn', 'sr', 'az', 'sl', 'kn',
  'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw', 'gl', 'mr', 'pa', 'si',
  'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu', 'am', 'yi', 'lo', 'uz', 'fo',
  'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha',
  'ba', 'jw', 'su',
];

/** The 25 European languages of Parakeet TDT 0.6B v3. Catalan is not one of them. */
const PARAKEET_V3_LANGUAGES = [
  'bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt',
  'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk',
];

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
    url: baseUrl ? `${baseUrl}/${spec.name}` : null,
  }));
}

/**
 * How a streaming model is fed.
 *
 * `chunkMs` is the size of the audio pushed into the stream, `language` the
 * per-stream language option and `tailPaddingMs` the silence appended before
 * the stream is finished. The offline models transcribe a whole recording at
 * once, so they have no streaming settings.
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

const WHISPER_REPOSITORY_PREFIX = 'csukuangfj/sherpa-onnx-';
const WHISPER_SMALL_REVISION = '8f3c18b358db4d1f2fc1eae49d75cd20989e4309';
const WHISPER_TURBO_REVISION = '2ca6ff69fc878651b770880507669577ac41c2ff';
const WHISPER_MEDIUM_REVISION = '8c31d28503847560985df21f90e14f0c736e075e';
const CANARY_REVISION = '9077164e0d3dd1d5353743e89ceaa1d3a770838c';

const WHISPER_SMALL_SOURCE = huggingFaceSource(
  `${WHISPER_REPOSITORY_PREFIX}whisper-small`,
  WHISPER_SMALL_REVISION
);
const WHISPER_TURBO_SOURCE = huggingFaceSource(
  `${WHISPER_REPOSITORY_PREFIX}whisper-turbo`,
  WHISPER_TURBO_REVISION
);
const WHISPER_MEDIUM_SOURCE = huggingFaceSource(
  `${WHISPER_REPOSITORY_PREFIX}whisper-medium`,
  WHISPER_MEDIUM_REVISION
);
const CANARY_SOURCE = huggingFaceSource(
  `${WHISPER_REPOSITORY_PREFIX}nemo-canary-180m-flash-en-es-de-fr-int8`,
  CANARY_REVISION
);

const WHISPER_SMALL_FILES = runtimeFiles(
  [
    {
      role: 'encoder',
      name: 'small-encoder.int8.onnx',
      bytes: 112442483,
      sha256: '4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9',
    },
    {
      role: 'decoder',
      name: 'small-decoder.int8.onnx',
      bytes: 262226114,
      sha256: 'acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee',
    },
    {
      role: 'tokens',
      name: 'small-tokens.txt',
      bytes: 816730,
      sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126',
    },
  ],
  WHISPER_SMALL_SOURCE.baseUrl
);

const WHISPER_TURBO_FILES = runtimeFiles(
  [
    {
      role: 'encoder',
      name: 'turbo-encoder.int8.onnx',
      bytes: 674716297,
      sha256: 'b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b',
    },
    {
      role: 'decoder',
      name: 'turbo-decoder.int8.onnx',
      bytes: 361080764,
      sha256: '20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547',
    },
    {
      role: 'tokens',
      name: 'turbo-tokens.txt',
      bytes: 816730,
      sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126',
    },
  ],
  WHISPER_TURBO_SOURCE.baseUrl
);

const WHISPER_MEDIUM_FILES = runtimeFiles(
  [
    {
      role: 'encoder',
      name: 'medium-encoder.int8.onnx',
      bytes: 374196283,
      sha256: '1c54582b4d829de0089f6cb63bbbdb3bf7555398bacaf855fbecf1a84dfd193e',
    },
    {
      role: 'decoder',
      name: 'medium-decoder.int8.onnx',
      bytes: 571059257,
      sha256: '595d00a338a365a7bfa0ca7f296cabc639583bef770ab6130df90f49a6412747',
    },
    {
      role: 'tokens',
      name: 'medium-tokens.txt',
      bytes: 816730,
      sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126',
    },
  ],
  WHISPER_MEDIUM_SOURCE.baseUrl
);

const CANARY_FILES = runtimeFiles(
  [
    {
      role: 'encoder',
      name: 'encoder.int8.onnx',
      bytes: 132678643,
      sha256: '7a75b4e2a5857a6dcc0819503bbe3fad66943db4a3ccf21d3f27c633667d303f',
    },
    {
      role: 'decoder',
      name: 'decoder.int8.onnx',
      bytes: 74437848,
      sha256: 'e41a2ab9c0c2fe81a1e8ade5a45fb02a74bc4db7d1f91b89a54a25e2cf79cba2',
    },
    {
      role: 'tokens',
      name: 'tokens.txt',
      bytes: 53555,
      sha256: '2dae6fc7815f9640645e0c765522b278ee0cef49b482d91f6913e334628d3e77',
    },
  ],
  CANARY_SOURCE.baseUrl
);

const MODELS = [
  {
    id: 'parakeet-tdt-0.6b-v3-int8',
    displayName: 'NVIDIA Parakeet TDT 0.6B v3 (int8)',
    modelName: V3_ARCHIVE_NAME,
    kind: 'offline',
    languages: PARAKEET_V3_LANGUAGES,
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
    languages: PARAKEET_V3_LANGUAGES,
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
    // Only the languages checked on this model: the package README names
    // "en", "ja" and "auto", and the FLEURS benchmark ran es, en and fr.
    languages: ['es', 'en', 'fr', 'ja'],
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
      streaming: streamingSettings({ chunkMs: 100, language: 'es', tailPaddingMs: 1120 }),
    },
  },
  {
    id: 'whisper-small-int8',
    displayName: 'OpenAI Whisper Small (int8)',
    modelName: 'whisper-small',
    kind: 'offline',
    languages: WHISPER_LANGUAGES,
    directoryName: `whisper-small-int8-csukuangfj-${WHISPER_SMALL_REVISION}`,
    source: WHISPER_SMALL_SOURCE,
    files: WHISPER_SMALL_FILES,
    totalBytes: totalBytesOf(WHISPER_SMALL_FILES),
    license: {
      ...MIT,
      attribution: 'OpenAI Whisper (openai/whisper), ONNX int8 export by the sherpa-onnx project',
    },
    recognizer: {
      type: 'offline',
      modelType: 'whisper',
      featureDim: 80,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
    },
  },
  {
    id: 'whisper-large-v3-turbo-int8',
    displayName: 'OpenAI Whisper Large v3 Turbo (int8)',
    modelName: 'whisper-large-v3-turbo',
    kind: 'offline',
    languages: WHISPER_LANGUAGES,
    directoryName: `whisper-large-v3-turbo-int8-csukuangfj-${WHISPER_TURBO_REVISION}`,
    source: WHISPER_TURBO_SOURCE,
    files: WHISPER_TURBO_FILES,
    totalBytes: totalBytesOf(WHISPER_TURBO_FILES),
    license: {
      ...MIT,
      attribution: 'OpenAI Whisper (openai/whisper), ONNX int8 export by the sherpa-onnx project',
    },
    recognizer: {
      type: 'offline',
      modelType: 'whisper',
      featureDim: 128,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
    },
  },
  {
    id: 'whisper-medium-int8',
    displayName: 'OpenAI Whisper Medium (int8)',
    modelName: 'whisper-medium',
    kind: 'offline',
    languages: WHISPER_LANGUAGES,
    directoryName: `whisper-medium-int8-csukuangfj-${WHISPER_MEDIUM_REVISION}`,
    source: WHISPER_MEDIUM_SOURCE,
    files: WHISPER_MEDIUM_FILES,
    totalBytes: totalBytesOf(WHISPER_MEDIUM_FILES),
    license: {
      ...MIT,
      attribution: 'OpenAI Whisper (openai/whisper), ONNX int8 export by the sherpa-onnx project',
    },
    recognizer: {
      type: 'offline',
      modelType: 'whisper',
      featureDim: 80,
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
    },
  },
  {
    id: 'canary-180m-flash-int8',
    displayName: 'NVIDIA Canary 180M Flash (int8)',
    modelName: 'canary-180m-flash',
    kind: 'offline',
    languages: ['en', 'es', 'de', 'fr'],
    directoryName: `canary-180m-flash-int8-csukuangfj-${CANARY_REVISION}`,
    source: CANARY_SOURCE,
    files: CANARY_FILES,
    totalBytes: totalBytesOf(CANARY_FILES),
    license: {
      ...CC_BY_4_0,
      attribution: 'NVIDIA Canary 180M Flash (nvidia/canary-180m-flash), ONNX int8 export by the sherpa-onnx project',
    },
    recognizer: {
      type: 'offline',
      modelType: 'canary',
      featureDim: 128,
      defaultLanguage: 'en',
      sampleRate: 16000,
      decodingMethod: 'greedy_search',
      provider: 'cpu',
      streaming: streamingSettings(),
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
