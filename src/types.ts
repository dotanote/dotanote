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
