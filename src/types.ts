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
  /** Id of the catalog model that produced the transcript. */
  modelId?: string;
  providerName: string;
}

/**
 * Lifecycle of an on-device model inside the desktop app.
 *
 * `not-installed` -> `downloading` -> `extracting` -> `verifying` -> `loading`
 * -> `ready`, with `error` as the failure state. `installed` is the state of
 * a model that is verified on disk but is not the one in memory. The renderer
 * only mirrors these states.
 */
export type DesktopModelState =
  | 'not-installed'
  | 'installed'
  | 'downloading'
  | 'extracting'
  | 'verifying'
  | 'loading'
  | 'ready'
  | 'error';

export interface DesktopModelStatus {
  status: DesktopModelState;
  modelName: string;
  /** Catalog model this state belongs to. */
  modelId?: string;
  /** Download progress between 0 and 1. */
  progress?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  /** Short English explanation, shown to the user when something fails. */
  message?: string;
}

/** The license a model is distributed under and the credit it requires. */
export interface DesktopModelLicense {
  /** SPDX-style identifier, e.g. `CC-BY-4.0`. */
  id: string;
  name: string;
  url: string;
  attribution: string;
}

/** The state of one model of the catalog. */
export interface DesktopModelCatalogEntry {
  modelId: string;
  displayName: string;
  kind: 'offline' | 'streaming';
  /** `auto` plus the offered dictation languages the model can transcribe. */
  languages?: string[];
  status: DesktopModelState;
  /** Size of the runtime files of the model, in bytes. */
  sizeBytes?: number;
  progress?: number;
  message?: string;
  license?: DesktopModelLicense;
}

/** Every model of the catalog with its state, as the settings show them. */
export interface DesktopModelCatalog {
  defaultModelId: string;
  /** The model that is loaded right now. */
  activeModelId: string;
  activeModelName: string;
  models: DesktopModelCatalogEntry[];
}

export interface DesktopTranscriptionResult {
  text: string;
  metadata: ModelMetadata;
  elapsedMs?: number;
  /** The user cancelled while transcribing: the text is empty and must not be used. */
  cancelled?: boolean;
  /** Voice detection found no speech, so the model never ran. */
  noSpeech?: boolean;
}

/** What the About page shows about the installed app. */
export interface DesktopAppInfo {
  version: string;
  /** The folder where models and settings live. */
  dataPath: string;
}

/**
 * A message the Electron main process sends to the renderer, for example the
 * macOS microphone permission result.
 */
export interface DesktopNotice {
  type: 'info' | 'warning' | 'error';
  title: string;
  description: string;
}

export type ShortcutMode = 'auto' | 'hold' | 'toggle';

/** The settings of the global dictation shortcut, as the main process holds them. */
export interface DictationSettingsState {
  /** Electron accelerator, for example `CommandOrControl+Shift+Space`. */
  accelerator: string;
  /** Paste the transcript into the focused app after copying it. */
  pasteIntoFocusedApp: boolean;
  /**
   * `auto`: record while Fn is held, a tap latches. `hold`: only while held.
   * `toggle`: press once to start, once to stop.
   */
  shortcutMode: ShortcutMode;
  /** The accelerator is registered right now. */
  shortcutActive: boolean;
}

export type DictationLanguage = 'auto' | 'es' | 'en' | 'ca';

export type DictationState = 'idle' | 'recording' | 'transcribing';

/** Where on the screen the recording pill floats. */
export type PillPosition =
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'top-left'
  | 'top-center'
  | 'top-right';

/** The dictation preferences the main process applies to every transcript. */
export interface AppSettingsState {
  language: DictationLanguage;
  /** The languages the selected model handles, `auto` first. */
  languages: DictationLanguage[];
  /** Trim silence and skip recordings without speech. */
  vad: boolean;
  removeFillers: boolean;
  /** Plain words or `wrong -> right` replacements. */
  customWords: string[];
  unloadAfterIdle: boolean;
  /** A floating pill shows recording and transcribing while another app is in front. */
  showRecordingPill: boolean;
  pillPosition: PillPosition;
  /** Start dotanote hidden when the user logs in (installed macOS app only). */
  openAtLogin: boolean;
  /** A short blip when recording starts and stops. */
  soundFeedback: boolean;
  /**
   * The first-run assistant was finished or skipped for good. Absent when the
   * main process is older than the assistant, which then never shows it.
   */
  onboardingCompleted?: boolean;
  /** The languages chosen in the assistant: `es`, `en` and `ca`. */
  preferredLanguages?: DictationLanguage[];
  /** The voice detection model is installed. */
  vadAvailable: boolean;
  /** Why voice detection is not working, shown under its toggle. */
  vadNote: string | null;
  /** Why the chosen language has no effect on the loaded model. */
  languageNote: string | null;
}

export type AppSettingsPatch = Partial<
  Pick<
    AppSettingsState,
    | 'language'
    | 'vad'
    | 'removeFillers'
    | 'customWords'
    | 'unloadAfterIdle'
    | 'showRecordingPill'
    | 'pillPosition'
    | 'openAtLogin'
    | 'soundFeedback'
    | 'onboardingCompleted'
    | 'preferredLanguages'
  >
>;

/** What happened to a transcript the main process was asked to insert. */
export interface InsertTextResult {
  copied: boolean;
  pasted: boolean;
  /** Why the text was not pasted. */
  reason?: 'empty' | 'disabled' | 'app-focused' | 'accessibility' | 'unsupported' | 'failed';
  /** The main process already told the user why the paste failed. */
  notified?: boolean;
}

/** The operating system permissions dictation depends on. */
export interface DesktopPermissions {
  microphone: 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown' | 'not-applicable';
  /** Allowed to send keystrokes to other apps (needed to paste). */
  accessibility: boolean;
}

/**
 * The only surface the Electron preload exposes to the React app.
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
  /** The state of every model of the catalog. */
  getModelCatalog(): Promise<DesktopModelCatalog>;
  /** Switches to another model of the catalog. */
  selectModel(modelId: string): Promise<DesktopModelCatalog>;
  /** Deletes the files of an installed model that is not in use. */
  deleteModel?(modelId: string): Promise<DesktopModelCatalog>;
  /** The app version and its data folder. */
  getAppInfo?(): Promise<DesktopAppInfo>;
  /** Opens the data folder in Finder. */
  openDataFolder?(): Promise<void>;
  /** Subscribes to model state changes; returns an unsubscribe function. */
  onModelStatus(listener: (status: DesktopModelStatus) => void): () => void;
  /** Subscribes to notices from the main process. */
  onNotice(listener: (notice: DesktopNotice) => void): () => void;
  // The dictation methods are optional: an older preload does not have them,
  // so the renderer checks before calling.

  /** The dictation shortcut and paste settings. */
  getDictationSettings?(): Promise<DictationSettingsState>;
  /** Changes the shortcut or the paste setting; `error` explains a rejected change. */
  updateDictationSettings?(patch: {
    accelerator?: string;
    pasteIntoFocusedApp?: boolean;
    shortcutMode?: ShortcutMode;
  }): Promise<{ settings: DictationSettingsState; error?: string }>;
  /** Subscribes to changes of the dictation settings the main process makes by itself, such as the shortcut being lost. */
  onDictationSettings?(listener: (settings: DictationSettingsState) => void): () => void;
  /** Copies the transcript to the clipboard and pastes it into the focused app when allowed. */
  insertText?(text: string): Promise<InsertTextResult>;
  /** Puts text on the clipboard; the page's own clipboard API fails when it is not focused. */
  copyText?(text: string): Promise<void>;
  /** The state of the microphone and Accessibility permissions. */
  getPermissions?(): Promise<DesktopPermissions>;
  /** Opens the system settings (or the permission prompt) for one permission. */
  openPermissionSettings?(kind: 'microphone' | 'accessibility'): Promise<DesktopPermissions>;
  /** Subscribes to the global dictation shortcut; returns an unsubscribe function. */
  onDictationToggle?(listener: () => void): () => void;
  /** Hold to talk: recording should start. */
  onDictationStart?(listener: () => void): () => void;
  /** Hold to talk: recording should stop and be transcribed. */
  onDictationStop?(listener: () => void): () => void;
  /** The key press was a chord: discard the recording. */
  onDictationCancel?(listener: () => void): () => void;
  /** Tells the menu bar item what the recorder is doing. */
  reportDictationState?(state: DictationState): void;
  /** The input level of the microphone (0 to 1) while recording, for the floating pill. */
  reportDictationLevel?(level: number): void;
  /** The language, voice detection, filler, custom word and unload settings. */
  getAppSettings?(): Promise<AppSettingsState>;
  /** Changes those settings; `error` explains a rejected change, `warning` a partial one. */
  updateAppSettings?(
    patch: AppSettingsPatch
  ): Promise<{ settings: AppSettingsState; error?: string; warning?: string }>;
  /** Subscribes to settings changed from the menu bar. */
  onAppSettingsChanged?(listener: (settings: AppSettingsState) => void): () => void;
  /** Shows sample pills on screen so the user can pick where the recording pill appears. */
  openPillChooser?(): void;
  /** Empties the menu bar list after the window confirmed; the window clears its own entries. */
  clearHistory?(): Promise<void>;
  /** Tells the menu bar how many transcriptions the window holds. */
  reportHistoryCount?(count: number): void;
  /** The menu bar cleared the history, so the window drops its entries too. */
  onHistoryCleared?(listener: () => void): () => void;
  /** Writes a new transcript into the export folder (General → Auto-Export). */
  exportTranscript(request: DesktopExportRequest): Promise<{ path: string }>;
  /** Saves notes where the user chooses in the Save As dialog; `saved` is false when they cancel. */
  exportNotes?(request: DesktopExportNotesRequest): Promise<DesktopExportNotesResult>;
  /** Keeps the 16 kHz samples of a dictation as the audio of a history entry. */
  saveRecording?(id: string, samples: Float32Array): Promise<void>;
  /** The entries that have audio, with its length. */
  listRecordings?(): Promise<DesktopRecording[]>;
  /** The wav file of an entry, or null when it has none. */
  readRecording?(id: string): Promise<Uint8Array | null>;
  /** Deletes the audio of one entry. */
  removeRecording?(id: string): Promise<void>;
}

/** The audio kept for one history entry. */
export interface DesktopRecording {
  id: string;
  durationMs: number;
}

/** What the renderer sends to export a transcript; the main process picks the file. */
export interface DesktopExportRequest {
  format: 'markdown' | 'txt' | 'pdf';
  text: string;
  timestamp: number;
}

/** What the renderer sends to export notes; the user picks the file in the Save As dialog. */
export interface DesktopExportNotesRequest {
  format: DesktopExportRequest['format'];
  /** `one` for the button of a note, `all` for Export all. */
  scope: 'one' | 'all';
  notes: { text: string; timestamp: number }[];
}

export type DesktopExportNotesResult = { saved: false } | { saved: true; path: string };

/**
 * Voice -> text.
 *
 * Every engine that turns a recording into text implements this contract:
 * the cloud providers today, and later the on-device Parakeet engine.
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
 * These rewrites always run in the cloud, so they have their own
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
