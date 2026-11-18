import { AIConfig, AudioSettings, GeneralSettings, MagicFormat } from '../types';

export function createDefaultAudioSettings(): AudioSettings {
  return {
    noiseSuppression: true,
    autoGainControl: true,
    vadSensitivity: 50,
    monitoring: false,
  };
}

const AUDIO_SETTINGS_KEY = 'vnote_audio_settings';

export function loadAudioSettings(): AudioSettings {
  const saved = localStorage.getItem(AUDIO_SETTINGS_KEY);
  if (!saved) return createDefaultAudioSettings();
  try {
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    const settings = createDefaultAudioSettings();
    if (typeof parsed.noiseSuppression === 'boolean')
      settings.noiseSuppression = parsed.noiseSuppression;
    if (typeof parsed.autoGainControl === 'boolean')
      settings.autoGainControl = parsed.autoGainControl;
    if (typeof parsed.vadSensitivity === 'number' && Number.isFinite(parsed.vadSensitivity))
      settings.vadSensitivity = Math.min(100, Math.max(0, parsed.vadSensitivity));
    if (typeof parsed.monitoring === 'boolean') settings.monitoring = parsed.monitoring;
    if (typeof parsed.deviceId === 'string' && parsed.deviceId) settings.deviceId = parsed.deviceId;
    if (typeof parsed.outputId === 'string' && parsed.outputId) settings.outputId = parsed.outputId;
    return settings;
  } catch {
    return createDefaultAudioSettings();
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
}

export function createDefaultAIConfig(): AIConfig {
  return { useCustomKeys: false };
}

export function createDefaultGeneralSettings(): GeneralSettings {
  return {
    language: 'es',
    autoExportFormat: 'none',
    showHints: true,
    defaultSidebarVisible: true,
    defaultDashboardVisible: true,
  };
}

export function createDefaultMagicFormats(): MagicFormat[] {
  return [
    {
      id: 'default',
      name: 'Executive',
      prompt:
        'Act as an expert executive assistant. Transform this transcript into a professional, structured note. Preserve the original language.',
      isDefault: true,
      isPinned: true,
    },
    {
      id: 'formal',
      name: 'Formal',
      prompt:
        'Rewrite this text in a highly professional, formal, corporate tone. Preserve the original language.',
      isPinned: true,
    },
    {
      id: 'casual',
      name: 'Casual',
      prompt:
        'Rewrite this text in a warm, friendly, conversational tone. Preserve the original language.',
      isPinned: true,
    },
    {
      id: 'puntual',
      name: 'Key Points',
      prompt:
        'Extract the key points from this text and present them as a concise bulleted list. Preserve the original language.',
      isPinned: true,
    },
  ];
}

/**
 * The switch in Settings decides whether the stored keys are used at all, so
 * a key that is stored while the switch is off does not count.
 */
export function hasApiKeys(config: AIConfig): boolean {
  if (!config.useCustomKeys) return false;

  return Boolean(
    config.groqKey ||
    config.geminiKey ||
    config.anthropicKey ||
    config.qwenKey ||
    config.openRouterKey
  );
}

/**
 * Only Groq and Gemini transcribe; the other providers rewrite text.
 */
export function hasTranscriptionKeys(config: AIConfig): boolean {
  if (!config.useCustomKeys) return false;

  return Boolean(config.groqKey || config.geminiKey);
}

export function loadAIConfig(): AIConfig {
  const saved = localStorage.getItem('vnote_ai_config');
  if (!saved) return createDefaultAIConfig();
  try {
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    const config = createDefaultAIConfig();
    if (typeof parsed.useCustomKeys === 'boolean') config.useCustomKeys = parsed.useCustomKeys;
    if (typeof parsed.geminiKey === 'string') config.geminiKey = parsed.geminiKey;
    if (typeof parsed.groqKey === 'string') config.groqKey = parsed.groqKey;
    if (typeof parsed.anthropicKey === 'string') config.anthropicKey = parsed.anthropicKey;
    if (typeof parsed.openRouterKey === 'string') config.openRouterKey = parsed.openRouterKey;
    if (typeof parsed.qwenKey === 'string') config.qwenKey = parsed.qwenKey;
    if (typeof parsed.openRouterModel === 'string') config.openRouterModel = parsed.openRouterModel;
    if (typeof parsed.qwenModel === 'string') config.qwenModel = parsed.qwenModel;
    return config;
  } catch {
    return createDefaultAIConfig();
  }
}

export function loadGeneralSettings(): GeneralSettings {
  const saved = localStorage.getItem('vnote_general_settings');
  if (!saved) return createDefaultGeneralSettings();
  try {
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    const settings = createDefaultGeneralSettings();
    if (typeof parsed.language === 'string') settings.language = parsed.language;
    const validFormats = ['none', 'markdown', 'txt', 'pdf'] as const;
    if (validFormats.includes(parsed.autoExportFormat as (typeof validFormats)[number])) {
      settings.autoExportFormat = parsed.autoExportFormat as GeneralSettings['autoExportFormat'];
    }
    if (typeof parsed.showHints === 'boolean') settings.showHints = parsed.showHints;
    if (typeof parsed.defaultSidebarVisible === 'boolean')
      settings.defaultSidebarVisible = parsed.defaultSidebarVisible;
    if (typeof parsed.defaultDashboardVisible === 'boolean')
      settings.defaultDashboardVisible = parsed.defaultDashboardVisible;
    return settings;
  } catch {
    return createDefaultGeneralSettings();
  }
}

const LEGACY_FORMAT_PROMPTS: Record<string, string> = {
  default:
    'Actúa como un asistente ejecutivo experto. Transforma esta transcripción en una nota profesional y estructurada.',
  formal: 'Reescribe este texto con un tono altamente profesional, formal y corporativo.',
  casual: 'Reescribe este texto con un tono cercano, amigable y conversacional.',
  puntual:
    'Extrae los puntos clave de este texto y preséntalos en una lista de viñetas (bullet points) concisa.',
};

export function loadMagicFormats(): MagicFormat[] {
  const saved = localStorage.getItem('vnote_formats');
  if (!saved) return createDefaultMagicFormats();
  try {
    const parsed = JSON.parse(saved) as MagicFormat[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      const defaults = createDefaultMagicFormats();
      return parsed.map((format) => {
        const builtin = defaults.find((candidate) => candidate.id === format.id);
        if (!builtin) return format;
        // Exact matching preserves edits while updating untouched built-in copy.
        return {
          ...format,
          name: format.id === 'puntual' && format.name === 'Puntual' ? builtin.name : format.name,
          prompt:
            format.prompt === LEGACY_FORMAT_PROMPTS[format.id] ? builtin.prompt : format.prompt,
        };
      });
    }
    return createDefaultMagicFormats();
  } catch {
    return createDefaultMagicFormats();
  }
}
