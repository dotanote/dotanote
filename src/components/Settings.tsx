import React, { useState, useEffect } from 'react';
import {
  Settings,
  Volume2,
  Keyboard,
  ChevronLeft,
  Mic,
  Edit2,
  Sparkles,
  Pin,
  Cpu,
  ExternalLink,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { hasApiKeys } from '../lib/settings';
import { Shortcut, displayKeys, keysFromEvent } from '../lib/shortcuts';
import { hintTitle, useHints } from '../lib/hints';
import { ExportFormat, availableExportFormats } from '../lib/export';
import {
  AudioSettings as AudioSettingsType,
  MagicFormat,
  AIConfig,
  GeneralSettings as GeneralSettingsType,
} from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { ModelSelector } from './ModelSelector';
import { DictationSettings } from './DictationSettings';
import { DesktopPreferences } from './DesktopPreferences';
import { ClearHistory } from './ClearHistory';
import { isDesktopApp } from '../services/engines/desktopBridge';

interface SettingsProps {
  onClose: () => void;
  audioSettings: AudioSettingsType;
  setAudioSettings: React.Dispatch<React.SetStateAction<AudioSettingsType>>;
  generalSettings: GeneralSettingsType;
  setGeneralSettings: React.Dispatch<React.SetStateAction<GeneralSettingsType>>;
  magicFormats: MagicFormat[];
  setMagicFormats: React.Dispatch<React.SetStateAction<MagicFormat[]>>;
  aiConfig: AIConfig;
  setAiConfig: React.Dispatch<React.SetStateAction<AIConfig>>;
  initialCategory?: string;
  /** Reports the category the user opened, so shortcuts can toggle it. */
  onCategoryChange?: (category: string) => void;
  /** The user is recording or dictating, so the model cannot change. */
  isBusy?: boolean;
  historyCount?: number;
  /** Deletes the whole history; the section is hidden when the app does not provide it. */
  onClearHistory?: () => void;
  shortcuts: Shortcut[];
  setShortcuts: React.Dispatch<React.SetStateAction<Shortcut[]>>;
  isMac: boolean;
}

export function SettingsWindow({
  onClose,
  audioSettings,
  setAudioSettings,
  generalSettings,
  setGeneralSettings,
  magicFormats,
  setMagicFormats,
  aiConfig,
  setAiConfig,
  initialCategory = 'Audio',
  onCategoryChange,
  isBusy = false,
  historyCount = 0,
  onClearHistory,
  shortcuts,
  setShortcuts,
  isMac,
}: SettingsProps) {
  const [activeCategory, setActiveCategory] = React.useState(initialCategory);

  // A shortcut can ask for another category while Settings is open.
  const [requestedCategory, setRequestedCategory] = React.useState(initialCategory);
  if (initialCategory !== requestedCategory) {
    setRequestedCategory(initialCategory);
    setActiveCategory(initialCategory);
  }

  const openCategory = (category: string) => {
    setActiveCategory(category);
    onCategoryChange?.(category);
  };
  const isDesktop = isDesktopApp();

  const categories = [
    { name: 'General', icon: <Settings size={18} /> },
    { name: 'Audio', icon: <Volume2 size={18} /> },
    // The local models only exist in the desktop build.
    ...(isDesktop ? [{ name: 'Local Model', icon: <Mic size={18} /> }] : []),
    { name: 'Magic Formats', icon: <Sparkles size={18} /> },
    { name: 'AI Providers', icon: <Cpu size={18} /> },
    { name: 'Shortcuts', icon: <Keyboard size={18} /> },
  ];

  return (
    <div className="absolute inset-0 bg-[#0a0a0a] z-50 flex flex-col">
      <header className="p-8 border-b border-white/5 flex items-center gap-4">
        <button
          onClick={onClose}
          aria-label="Back"
          className="p-2 hover:bg-white/5 rounded-full text-white/70 hover:text-white"
        >
          <ChevronLeft size={24} />
        </button>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <nav className="w-64 border-r border-white/5 p-4 space-y-2">
          {categories.map((cat) => (
            <button
              key={cat.name}
              onClick={() => openCategory(cat.name)}
              className={cn(
                'w-full flex items-center gap-3 p-3 rounded-xl transition-colors',
                activeCategory === cat.name
                  ? 'bg-white/10 text-white'
                  : 'text-white/50 hover:text-white hover:bg-white/5'
              )}
            >
              {cat.icon}
              <span className="text-sm font-medium">{cat.name}</span>
            </button>
          ))}
        </nav>

        <main className="flex-1 p-8 overflow-y-auto">
          <h2 className="text-xl font-bold text-white mb-6">{activeCategory}</h2>
          {activeCategory === 'General' ? (
            <>
              <GeneralSettings
                settings={generalSettings}
                onUpdate={setGeneralSettings}
                isDesktop={isDesktop}
              />
              {onClearHistory && (
                <div className="max-w-xl mt-8">
                  <ClearHistory count={historyCount} onClear={onClearHistory} />
                </div>
              )}
            </>
          ) : activeCategory === 'Audio' ? (
            <AudioSettings settings={audioSettings} onUpdate={setAudioSettings} />
          ) : activeCategory === 'Local Model' ? (
            <>
              <ModelSelector disabled={isBusy} />
              <DesktopPreferences />
            </>
          ) : activeCategory === 'Magic Formats' ? (
            <MagicFormatsSettings formats={magicFormats} setFormats={setMagicFormats} />
          ) : activeCategory === 'AI Providers' ? (
            <AIProvidersSettings config={aiConfig} setConfig={setAiConfig} />
          ) : activeCategory === 'Shortcuts' ? (
            <>
              {isDesktop && <DictationSettings />}
              <ShortcutSettings shortcuts={shortcuts} setShortcuts={setShortcuts} isMac={isMac} />
            </>
          ) : (
            <div className="text-white/50">{activeCategory} settings content will go here.</div>
          )}
        </main>
      </div>
    </div>
  );
}

function ShortcutSettings({
  shortcuts,
  setShortcuts,
  isMac,
}: {
  shortcuts: Shortcut[];
  setShortcuts: React.Dispatch<React.SetStateAction<Shortcut[]>>;
  isMac: boolean;
}) {
  const [capturingId, setCapturingId] = useState<string | null>(null);

  useEffect(() => {
    if (!capturingId) return;

    // Capture phase: the new keys must not also trigger the app's shortcuts.
    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const keys = keysFromEvent(e);
      if (!keys) return;

      setShortcuts((prev) => prev.map((s) => (s.id === capturingId ? { ...s, keys } : s)));
      setCapturingId(null);
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [capturingId, setShortcuts]);

  return (
    <div className="space-y-6 max-w-xl">
      <div className="space-y-4">
        {shortcuts.map((s) => (
          <div key={s.id} className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
            <span className="text-sm text-white">{s.label}</span>
            <button
              onClick={() => setCapturingId(s.id)}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-mono transition-colors',
                capturingId === s.id
                  ? 'bg-yellow-500/20 text-yellow-500'
                  : 'bg-white/10 text-white hover:bg-white/20'
              )}
            >
              {capturingId === s.id ? 'Press new keys...' : displayKeys(s.keys, isMac)}
              <Edit2 size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function AudioSettings({
  settings,
  onUpdate,
}: {
  settings: AudioSettingsType;
  onUpdate: React.Dispatch<React.SetStateAction<AudioSettingsType>>;
}) {
  const [devices, setDevices] = useState<{ input: MediaDeviceInfo[]; output: MediaDeviceInfo[] }>({
    input: [],
    output: [],
  });

  useEffect(() => {
    void navigator.mediaDevices.enumerateDevices().then((devices) => {
      setDevices({
        input: devices.filter((d) => d.kind === 'audioinput'),
        output: devices.filter((d) => d.kind === 'audiooutput'),
      });
    });
  }, []);

  const updateSetting = <K extends keyof AudioSettingsType>(
    key: K,
    value: AudioSettingsType[K]
  ) => {
    onUpdate((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-8 max-w-xl">
      <div className="space-y-4">
        <h3 className="text-sm font-medium text-white/70">Essential Audio Devices</h3>
        <div className="space-y-3">
          <Select
            label="Input Device (Microphone)"
            placeholder="Default Device"
            value={settings.deviceId || ''}
            onChange={(val) => updateSetting('deviceId', val)}
            options={devices.input.map((d) => ({
              value: d.deviceId,
              label: d.label || `Microphone ${d.deviceId.slice(0, 5)}`,
            }))}
          />
          <Select
            label="Output Device (Speaker)"
            placeholder="Default Device"
            value={settings.outputId || ''}
            onChange={(val) => updateSetting('outputId', val)}
            options={devices.output.map((d) => ({
              value: d.deviceId,
              label: d.label || `Speaker ${d.deviceId.slice(0, 5)}`,
            }))}
          />
        </div>
      </div>

      <div className="border-b border-white/10" />

      <div className="space-y-4">
        <h3 className="text-sm font-medium text-white/70">Advanced Audio Settings</h3>
        <div className="space-y-4">
          <Toggle
            label="Noise Suppression"
            description="Reduce background noise."
            enabled={settings.noiseSuppression}
            onToggle={() => updateSetting('noiseSuppression', !settings.noiseSuppression)}
          />
          <Toggle
            label="Automatic Gain Control"
            description="Normalize input volume."
            enabled={settings.autoGainControl}
            onToggle={() => updateSetting('autoGainControl', !settings.autoGainControl)}
          />
          <Slider
            label="Voice Detection Sensitivity"
            value={settings.vadSensitivity}
            onChange={(val) => updateSetting('vadSensitivity', val)}
          />
          <Toggle
            label="Audio Monitoring"
            description="Hear your own voice."
            enabled={settings.monitoring}
            onToggle={() => updateSetting('monitoring', !settings.monitoring)}
          />
        </div>
      </div>
    </div>
  );
}

function Select({
  label,
  options,
  value,
  onChange,
  placeholder,
  description,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (val: string) => void;
  /** An empty first choice, e.g. the system's default device. */
  placeholder?: string;
  description?: string;
}) {
  const id = React.useId();

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs text-white/50">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-[#151619] border border-white/10 rounded-lg p-2 text-sm text-white focus:outline-none focus:border-white/30"
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {description && <p className="text-xs text-white/40">{description}</p>}
    </div>
  );
}

function Toggle({
  label,
  description,
  enabled,
  onToggle,
}: {
  label: string;
  description?: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm text-white">{label}</div>
        {description && <div className="text-xs text-white/40">{description}</div>}
      </div>
      <button
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          'w-10 h-5 rounded-full relative transition-colors',
          enabled ? 'bg-white' : 'bg-white/10 hover:bg-white/20'
        )}
      >
        <div
          className={cn(
            'absolute top-1 w-3 h-3 rounded-full transition-all',
            enabled ? 'left-6 bg-black' : 'left-1 bg-white'
          )}
        />
      </button>
    </div>
  );
}

function Slider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span className="text-white">{label}</span>
        <span className="text-white/50">{value}%</span>
      </div>
      <input
        type="range"
        value={value}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="w-full h-1 bg-white/10 rounded-full appearance-none cursor-pointer accent-white"
      />
    </div>
  );
}

export function MagicFormatsSettings({
  formats,
  setFormats,
}: {
  formats: MagicFormat[];
  setFormats: React.Dispatch<React.SetStateAction<MagicFormat[]>>;
}) {
  const showHints = useHints();
  const updateFormat = (id: string, updates: Partial<MagicFormat>) => {
    setFormats((prev) => prev.map((f) => (f.id === id ? { ...f, ...updates } : f)));
  };

  const togglePin = (id: string) => {
    const format = formats.find((f) => f.id === id);
    if (!format) return;

    if (format.isDefault) return; // Default is always pinned conceptually

    if (!format.isPinned) {
      const pinnedCount = formats.filter((f) => f.isPinned && !f.isDefault).length;
      if (pinnedCount >= 3) {
        alert('You can pin up to 3 formats (plus the Executive one).');
        return;
      }
    }

    updateFormat(id, { isPinned: !format.isPinned });
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-4 mb-8">
        <h3 className="text-purple-400 font-medium flex items-center gap-2 mb-2">
          <Sparkles size={16} />
          What is the Magic Format?
        </h3>
        <p className="text-white/70 text-sm leading-relaxed">
          Custom instructions (prompts) that tell the AI how to rewrite your transcriptions. You can
          pin up to 3 formats to reach them quickly from the dropdown of each note.
        </p>
      </div>

      <div className="space-y-4">
        {formats.map((format) => (
          <div
            key={format.id}
            className="bg-[#151619] border border-white/10 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <h4 className="font-medium text-white">{format.name}</h4>
                {format.isDefault && (
                  <span className="bg-purple-500/20 text-purple-400 text-[10px] px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
                    Default
                  </span>
                )}
              </div>
              <button
                onClick={() => togglePin(format.id)}
                disabled={format.isDefault}
                className={cn(
                  'p-2 rounded-lg transition-colors',
                  format.isDefault
                    ? 'opacity-50 cursor-not-allowed text-yellow-500'
                    : format.isPinned
                      ? 'text-yellow-500 hover:bg-white/5'
                      : 'text-white/30 hover:text-white hover:bg-white/5'
                )}
                aria-label={
                  format.isDefault ? 'The default format is always active' : 'Pin to the quick menu'
                }
                title={hintTitle(
                  showHints,
                  format.isDefault ? 'The default format is always active' : 'Pin to the quick menu'
                )}
              >
                <Pin size={16} className={format.isPinned ? 'fill-current' : ''} />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-white/50">Prompt (Instructions for the AI)</label>
              <textarea
                value={format.prompt}
                onChange={(e) => updateFormat(format.id, { prompt: e.target.value })}
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg p-3 text-sm text-white/80 focus:outline-none focus:border-purple-500/50 focus:ring-1 focus:ring-purple-500/50 resize-none h-24 transition-all"
                placeholder="Write the instructions here..."
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AIProvidersSettings({
  config,
  setConfig,
}: {
  config: AIConfig;
  setConfig: React.Dispatch<React.SetStateAction<AIConfig>>;
}) {
  const updateConfig = (updates: Partial<AIConfig>) => {
    setConfig((prev) => ({ ...prev, ...updates }));
  };

  const hasKeys = hasApiKeys(config);

  return (
    <div className="space-y-8 max-w-2xl px-1">
      <div
        className={cn(
          'relative overflow-hidden rounded-2xl border transition-all duration-500',
          config.useCustomKeys
            ? 'border-purple-500/50 bg-purple-500/5 shadow-[0_0_20px_rgba(168,85,247,0.1)]'
            : 'border-white/10 bg-white/5'
        )}
      >
        <div className="p-6 flex items-start gap-4">
          <div
            className={cn(
              'p-3 rounded-xl transition-colors',
              config.useCustomKeys ? 'bg-purple-500 text-white' : 'bg-white/10 text-white/50'
            )}
          >
            {config.useCustomKeys ? <Zap size={24} /> : <ShieldCheck size={24} />}
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-lg font-semibold text-white">
                {hasKeys ? 'Your API keys' : 'No API keys'}
              </h3>
              <Toggle
                label=""
                enabled={config.useCustomKeys}
                onToggle={() => updateConfig({ useCustomKeys: !config.useCustomKeys })}
              />
            </div>
            <p className="text-sm text-white/50 leading-relaxed">
              {hasKeys
                ? 'Your own keys are used for the cloud features. The limits are the ones of your provider.'
                : config.useCustomKeys
                  ? 'Cloud features need your own API key. Add one below.'
                  : 'Cloud features need your own API key. Turn this on to add one.'}
            </p>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {config.useCustomKeys && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -20 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -20 }}
            className="space-y-8 overflow-hidden pb-8"
          >
            {/* These providers transcribe the audio. */}
            <div className="space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/30 px-1">
                Primary Providers
              </h4>
              <div className="grid gap-4">
                <ProviderInput
                  label="Groq Cloud"
                  icon={<Zap size={16} className="text-orange-400" />}
                  placeholder="gsk_..."
                  value={config.groqKey}
                  onChange={(val) => updateConfig({ groqKey: val })}
                  helpUrl="https://console.groq.com/keys"
                />
                <ProviderInput
                  label="Google Gemini"
                  icon={
                    <div className="w-4 h-4 bg-[#4285F4] rounded-sm flex items-center justify-center text-[10px] font-bold text-white">
                      G
                    </div>
                  }
                  placeholder="AIza..."
                  value={config.geminiKey}
                  onChange={(val) => updateConfig({ geminiKey: val })}
                  helpUrl="https://aistudio.google.com/app/apikey"
                />
              </div>
            </div>

            {/* These providers rewrite the text. */}
            <div className="space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/30 px-1">
                Reasoning & Quality
              </h4>
              <div className="grid gap-4">
                <ProviderInput
                  label="Anthropic Claude"
                  icon={
                    <div className="w-4 h-4 bg-[#D97757] rounded-sm flex items-center justify-center text-[10px] font-bold text-white">
                      C
                    </div>
                  }
                  placeholder="sk-ant-..."
                  value={config.anthropicKey}
                  onChange={(val) => updateConfig({ anthropicKey: val })}
                  helpUrl="https://console.anthropic.com/"
                />
                <div className="space-y-3 p-4 bg-white/5 rounded-2xl border border-white/5">
                  <ProviderInput
                    label="Qwen (Alibaba)"
                    icon={
                      <div className="w-4 h-4 bg-blue-500 rounded-sm flex items-center justify-center text-[10px] font-bold text-white">
                        Q
                      </div>
                    }
                    placeholder="sk-..."
                    value={config.qwenKey}
                    onChange={(val) => updateConfig({ qwenKey: val })}
                    helpUrl="https://dashscope.console.aliyun.com/apiKey"
                    noContainer
                  />
                  <div className="flex items-center gap-3 mt-2">
                    <div className="text-[10px] text-white/30 uppercase font-bold shrink-0">
                      Model
                    </div>
                    <input
                      type="text"
                      placeholder="e.g. qwen-max"
                      value={config.qwenModel || ''}
                      onChange={(e) => updateConfig({ qwenModel: e.target.value })}
                      className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/70 focus:outline-none focus:border-purple-500/50"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-widest text-white/30 px-1">
                Universal Access
              </h4>
              <div className="space-y-3 p-4 bg-white/5 rounded-2xl border border-white/5">
                <ProviderInput
                  label="OpenRouter"
                  icon={
                    <div className="w-4 h-4 bg-black border border-white/20 rounded-sm flex items-center justify-center text-[10px] font-bold text-white">
                      O
                    </div>
                  }
                  placeholder="sk-or-..."
                  value={config.openRouterKey}
                  onChange={(val) => updateConfig({ openRouterKey: val })}
                  helpUrl="https://openrouter.ai/keys"
                  noContainer
                />
                <div className="flex items-center gap-3 mt-2">
                  <div className="text-[10px] text-white/30 uppercase font-bold shrink-0">
                    Model
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. meta-llama/llama-3.1-405b"
                    value={config.openRouterModel || ''}
                    onChange={(e) => updateConfig({ openRouterModel: e.target.value })}
                    className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/70 focus:outline-none focus:border-purple-500/50"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 bg-purple-500/10 border border-purple-500/20 rounded-2xl">
              <p className="text-[10px] text-purple-300/80 leading-relaxed uppercase font-bold tracking-wider mb-2">
                Priority Logic
              </p>
              <p className="text-xs text-white/50 leading-relaxed">
                Dotanote handles fallbacks automatically. **Groq** is prioritized for instant
                transcription. **Claude** and **Qwen** are favored for formatting and executive
                summaries.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProviderInput({
  label,
  icon,
  placeholder,
  value,
  onChange,
  helpUrl,
  noContainer,
}: {
  label: string;
  icon: React.ReactNode;
  placeholder: string;
  value?: string;
  onChange: (val: string) => void;
  helpUrl: string;
  noContainer?: boolean;
}) {
  const content = (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-white/80">
          {icon}
          {label}
        </div>
        <a
          href={helpUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[10px] text-purple-400 hover:text-purple-300 flex items-center gap-1 transition-colors uppercase font-bold tracking-widest"
        >
          Get Key <ExternalLink size={10} />
        </a>
      </div>
      <input
        type="password"
        placeholder={placeholder}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-[#151619] border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500/50 transition-all font-mono"
      />
    </div>
  );

  if (noContainer) return content;

  return <div className="p-4 bg-white/5 rounded-2xl border border-white/5">{content}</div>;
}

const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  markdown: 'Markdown (.md)',
  txt: 'Plain Text (.txt)',
  pdf: 'PDF Document (.pdf)',
};

function GeneralSettings({
  settings,
  onUpdate,
  isDesktop,
}: {
  settings: GeneralSettingsType;
  onUpdate: React.Dispatch<React.SetStateAction<GeneralSettingsType>>;
  isDesktop: boolean;
}) {
  const updateSetting = <K extends keyof GeneralSettingsType>(
    key: K,
    value: GeneralSettingsType[K]
  ) => {
    onUpdate((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-8 max-w-xl">
      <div className="space-y-4">
        <h3 className="text-sm font-medium text-white/70">Preferences</h3>
        <div className="space-y-4">
          <Select
            label="Default Dictation Language"
            value={settings.language}
            onChange={(val) => updateSetting('language', val)}
            options={[
              { value: 'en', label: 'English' },
              { value: 'es', label: 'Spanish' },
              { value: 'fr', label: 'French' },
              { value: 'pt', label: 'Portuguese' },
              { value: 'auto', label: 'Auto-detect' },
            ]}
          />
          <Select
            label="Auto-Export Format"
            description={
              isDesktop
                ? 'New transcripts are saved in Documents/dotanote.'
                : 'New transcripts are downloaded by your browser.'
            }
            value={settings.autoExportFormat}
            onChange={(val) =>
              updateSetting('autoExportFormat', val as GeneralSettingsType['autoExportFormat'])
            }
            options={[
              { value: 'none', label: 'Disabled' },
              ...availableExportFormats(isDesktop).map((format) => ({
                value: format,
                label: EXPORT_FORMAT_LABELS[format],
              })),
            ]}
          />
        </div>
      </div>

      <div className="border-b border-white/10" />

      <div className="space-y-4">
        <h3 className="text-sm font-medium text-white/70">Startup & UI</h3>
        <div className="space-y-4">
          <Toggle
            label="Show UI Hints"
            description="Display contextual hints and tooltips."
            enabled={settings.showHints}
            onToggle={() => updateSetting('showHints', !settings.showHints)}
          />
          <Toggle
            label="Sidebar visible by default"
            description="Show the sidebar when opening the app."
            enabled={settings.defaultSidebarVisible}
            onToggle={() => updateSetting('defaultSidebarVisible', !settings.defaultSidebarVisible)}
          />
          <Toggle
            label="Dashboard visible by default"
            description="Show the stats dashboard automatically."
            enabled={settings.defaultDashboardVisible}
            onToggle={() =>
              updateSetting('defaultDashboardVisible', !settings.defaultDashboardVisible)
            }
          />
        </div>
      </div>
    </div>
  );
}
