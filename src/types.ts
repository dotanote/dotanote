export interface MagicFormat {
  id: string;
  name: string;
  prompt: string;
  isDefault?: boolean;
  isPinned: boolean;
}

export interface AudioSettings {
  noiseSuppression: boolean;
  autoGainControl: boolean;
  vadSensitivity: number;
  monitoring: boolean;
  deviceId?: string;
  outputId?: string;
}

export interface GeneralSettings {
  language: string;
  autoExportFormat: 'none' | 'markdown' | 'txt' | 'pdf';
  showHints: boolean;
  defaultSidebarVisible: boolean;
  defaultDashboardVisible: boolean;
}

export interface ModelMetadata {
  modelName: string;
  providerName: string;
}

/**
 * Lifecycle of the on-device Parakeet model inside the desktop app (T5.3).
 *
 * `missing` -> `downloading` -> `extracting` -> `loading` -> `ready`, with
 * `error` as the failure state. The renderer only mirrors these states.
 */
export type DesktopModelState =
  | 'missing'
  | 'downloading'
  | 'extracting'
  | 'loading'
  | 'ready'
  | 'error';

export interface DesktopModelStatus {
  status: DesktopModelState;
  modelName: string;
  /** Download progress between 0 and 1. */
  progress?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  /** Short English explanation, shown to the user when something fails. */
  message?: string;
}

export interface DesktopTranscriptionResult {
  text: string;
  metadata: ModelMetadata;
  elapsedMs?: number;
}

/**
 * A message the Electron main process sends to the renderer, for example the
 * macOS microphone permission result (L19).
 */
export interface DesktopNotice {
  type: 'info' | 'warning' | 'error';
  title: string;
  description: string;
}

/**
 * The only surface the Electron preload exposes to the React app (T5.1).
 *
 * The renderer never touches Node or Electron directly: it decodes the
 * recording, resamples it to 16 kHz mono and asks the main process to run
 * the local recognizer.
 */
export interface DesktopBridge {
  readonly isDesktop: true;
  /** Runs the local recognizer over 16 kHz mono samples. */
  transcribe(samples: Float32Array): Promise<DesktopTranscriptionResult>;
  /** Current model state, so a late renderer still learns about it. */
  getModelStatus(): Promise<DesktopModelStatus>;
  /** Starts (or retries) the model download. */
  downloadModel(): Promise<DesktopModelStatus>;
  /** Subscribes to model state changes; returns an unsubscribe function. */
  onModelStatus(listener: (status: DesktopModelStatus) => void): () => void;
  /** Subscribes to notices from the main process. */
  onNotice(listener: (notice: DesktopNotice) => void): () => void;
}

/**
 * Voice -> text.
 *
 * Every engine that turns a recording into text implements this contract:
 * the cloud providers today, and later the on-device Parakeet engine (S1).
 * The input stays an audio `Blob` plus the language/dictionary prompt so the
 * same call sites work for every engine; a local engine decodes the blob
 * itself.
 */
export interface TranscriptionEngine {
  name: string;
  transcribe(
    audioBlob: Blob,
    languagePrompt: string
  ): Promise<{ text: string; metadata: ModelMetadata }>;
}

/**
 * Text -> text (Magic Format and other rewriting).
 *
 * These rewrites always run in the cloud (S7), so they have their own
 * contract and are never used to transcribe audio.
 */
export interface EnhancementProvider {
  name: string;
  enhance(text: string, customPrompt?: string): Promise<{ text: string; metadata: ModelMetadata }>;
}

export interface AIConfig {
  useCustomKeys: boolean;
  geminiKey?: string;
  groqKey?: string;
  anthropicKey?: string;
  openRouterKey?: string;
  qwenKey?: string;
  openRouterModel?: string; // e.g. "meta-llama/llama-3.1-405b-instruct"
  qwenModel?: string; // e.g. "qwen-max"
}

export interface AIError {
  message: string;
  provider: string;
  code?: number;
  isQuotaExceeded: boolean;
}
