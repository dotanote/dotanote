import { Boxes, Clock, Cloud, Info, Settings, SlidersHorizontal } from 'lucide-react';
import { ComponentType, memo, useCallback, useEffect, useMemo, useState } from 'react';

import { ToastContainer, ToastMessage } from '../components/Toast';
import { useAppSettings } from '../hooks/useAppSettings';
import { useDesktopDictation } from '../hooks/useDesktopDictation';
import { useDictationSettings, usePermissions } from '../hooks/useDictationSettings';
import { useTranscriptHistory } from '../hooks/useTranscriptHistory';
import { getFormatPrompt } from '../lib/magic-format';
import { withOutputLanguage } from '../lib/output-language';
import { loadAIConfig, loadMagicFormats } from '../lib/settings';
import { cn } from '../lib/utils';
import { AIOrchestrator } from '../services/AIOrchestrator';
import { useDesktopModelCatalog } from '../services/engines/desktopCatalog';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { AIConfig, DesktopAppInfo, DesktopNotice, MagicFormat } from '../types';
import { loadExperimentalCloud, saveExperimentalCloud } from './experimental';
import { footerStatus, hasNoModel, isTransient } from './model-status';
import { AboutPage } from './pages/AboutPage';
import { AdvancedPage } from './pages/AdvancedPage';
import { CloudPage } from './pages/CloudPage';
import { GeneralPage } from './pages/GeneralPage';
import { HistoryPage } from './pages/HistoryPage';
import { ModelsPage } from './pages/ModelsPage';

type SectionId = 'general' | 'history' | 'models' | 'advanced' | 'about' | 'cloud';

interface NavItem {
  id: SectionId;
  label: string;
  icon: ComponentType<{ size?: number }>;
}

const NAV: NavItem[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'models', label: 'Models', icon: Boxes },
  { id: 'advanced', label: 'Advanced', icon: SlidersHorizontal },
];

const CLOUD_NAV: NavItem = { id: 'cloud', label: 'Cloud & Magic Format', icon: Cloud };
const ABOUT_NAV: NavItem = { id: 'about', label: 'About', icon: Info };

/** How often the models are asked again while one is installing or the list is open. */
const CATALOG_POLL_MS = 1000;

/** The toasts only change when one comes or goes, so a poll never restarts their timers. */
const Toasts = memo(ToastContainer);

function Wordmark() {
  return (
    <div className="flex items-center gap-1.5 px-3 pb-4 pt-5 text-lg font-semibold tracking-tight text-ink">
      <span>dotanote</span>
      <span aria-hidden="true" className="h-2 w-2 translate-y-0.5 rounded-full bg-accent" />
    </div>
  );
}

/** The window of the desktop app: five sections, plus the cloud one when it is turned on. */
export function DesktopApp() {
  if (!getDesktopBridge()) {
    return (
      <div className="flex h-screen items-center justify-center p-8 text-center text-sm text-muted">
        dotanote runs inside the desktop app. Open it from the menu bar.
      </div>
    );
  }

  return <DesktopShell />;
}

function DesktopShell() {
  const [section, setSection] = useState<SectionId>('general');
  const [experimental, setExperimental] = useState(loadExperimentalCloud);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [info, setInfo] = useState<DesktopAppInfo | null>(null);
  const [aiConfig, setAiConfig] = useState<AIConfig>(loadAIConfig);
  const [magicFormats, setMagicFormats] = useState<MagicFormat[]>(loadMagicFormats);

  const app = useAppSettings();
  const dictation = useDictationSettings();
  const permissions = usePermissions();
  const history = useTranscriptHistory();

  const [polling, setPolling] = useState(false);
  const { catalog, refresh } = useDesktopModelCatalog(polling ? CATALOG_POLL_MS : 0);

  const notify = useCallback((notice: DesktopNotice | ToastMessage) => {
    setToasts((previous) => {
      // The same failure twice in a row would stack two identical toasts.
      const last = previous[previous.length - 1];
      if (
        notice.type === 'error' &&
        last?.type === 'error' &&
        last.title === notice.title &&
        last.description === notice.description
      ) {
        return previous;
      }
      return [
        ...previous,
        {
          id: crypto.randomUUID(),
          type: notice.type,
          title: notice.title,
          description: notice.description,
        },
      ];
    });
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  useDesktopDictation({ addEntry: history.add, notify });

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const unsubscribers = [bridge.onNotice(notify), bridge.onModelStatus(() => void refresh())];
    void bridge
      .getAppInfo?.()
      .then(setInfo)
      .catch(() => undefined);

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [notify, refresh]);

  // The main process owns the model state; ask again while it is moving.
  const wantsPolling = section === 'models' || (catalog?.models.some(isTransient) ?? false);
  if (wantsPolling !== polling) setPolling(wantsPolling);

  useEffect(() => {
    localStorage.setItem('vnote_ai_config', JSON.stringify(aiConfig));
  }, [aiConfig]);

  useEffect(() => {
    localStorage.setItem('vnote_formats', JSON.stringify(magicFormats));
  }, [magicFormats]);

  const modelNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const entry of catalog?.models ?? []) names[entry.modelId] = entry.displayName;
    return names;
  }, [catalog]);

  // Providers use only the keys entered in the cloud settings.
  const orchestrator = useMemo(
    () => (experimental ? new AIOrchestrator(aiConfig) : null),
    [experimental, aiConfig]
  );

  const changeExperimental = (enabled: boolean) => {
    saveExperimentalCloud(enabled);
    setExperimental(enabled);
  };

  const enhance = async (id: string, formatId?: string) => {
    const item = history.entries.find((entry) => entry.id === id);
    if (!item || item.enhancedText || item.isEnhancing || !orchestrator) return;

    history.patch(id, { isEnhancing: true });
    try {
      const prompt = withOutputLanguage(getFormatPrompt(magicFormats, formatId), item.outputLanguage);
      const { text } = await orchestrator.enhance(item.text, prompt);
      history.patch(id, { enhancedText: text, isEnhancing: false });
    } catch (failure) {
      console.error('Error enhancing transcription:', failure);
      history.patch(id, { isEnhancing: false });
      const message = failure instanceof Error ? failure.message.toLowerCase() : '';
      const quota = message.includes('quota') || message.includes('429');
      notify({
        type: 'error',
        title: quota ? 'Quota Exceeded' : 'Enhancement Failed',
        description: quota
          ? 'Your provider tokens are depleted.'
          : 'All cloud enhancers failed to respond.',
      });
    }
  };

  const bridge = getDesktopBridge();
  const nav = [...NAV, ...(experimental ? [CLOUD_NAV] : []), ABOUT_NAV];
  const active = nav.some((item) => item.id === section) ? section : 'general';
  const footer = footerStatus(catalog);
  const noModel = hasNoModel(catalog);

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Sections" className="w-48 shrink-0 border-r border-line bg-sidebar px-2">
          <Wordmark />
          <ul className="space-y-0.5">
            {nav.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={active === item.id ? 'page' : undefined}
                    onClick={() => setSection(item.id)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                      active === item.id
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'text-muted hover:bg-canvas hover:text-ink'
                    )}
                  >
                    <Icon size={16} />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          {active === 'general' && (
            <GeneralPage
              app={app}
              dictation={dictation}
              permissions={permissions}
              noModel={noModel}
              onOpenModels={() => setSection('models')}
            />
          )}
          {active === 'history' && (
            <HistoryPage
              entries={history.entries}
              modelNames={modelNames}
              onDelete={history.remove}
              onPin={history.pin}
              onClear={history.clearAll}
              magicFormat={
                experimental
                  ? { formats: magicFormats, onEnhance: (id, formatId) => void enhance(id, formatId) }
                  : undefined
              }
            />
          )}
          {active === 'models' && (
            <ModelsPage
              catalog={catalog}
              onUse={async (modelId) => {
                try {
                  await bridge?.selectModel(modelId);
                } finally {
                  await refresh();
                }
              }}
              onRetry={async () => {
                try {
                  await bridge?.downloadModel();
                } finally {
                  await refresh();
                }
              }}
              onDelete={
                typeof bridge?.deleteModel === 'function'
                  ? async (modelId) => {
                      try {
                        await bridge.deleteModel?.(modelId);
                      } finally {
                        await refresh();
                      }
                    }
                  : undefined
              }
            />
          )}
          {active === 'advanced' && (
            <AdvancedPage
              app={app}
              experimental={experimental}
              onExperimentalChange={changeExperimental}
            />
          )}
          {active === 'cloud' && (
            <CloudPage
              aiConfig={aiConfig}
              setAiConfig={setAiConfig}
              magicFormats={magicFormats}
              setMagicFormats={setMagicFormats}
            />
          )}
          {active === 'about' && <AboutPage info={info} catalog={catalog} />}
        </main>
      </div>

      <footer className="flex items-center justify-between gap-4 border-t border-line bg-sidebar px-4 py-1.5 text-xs text-muted">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              footer.tone === 'ok' && 'bg-ok',
              footer.tone === 'busy' && 'animate-pulse bg-accent',
              footer.tone === 'error' && 'bg-danger',
              footer.tone === 'idle' && 'bg-muted'
            )}
          />
          <span role="status" className="truncate">
            {footer.modelName && <span className="text-ink">{footer.modelName} · </span>}
            {footer.text}
          </span>
        </div>
        {info && <span className="shrink-0">v{info.version}</span>}
      </footer>

      <Toasts messages={toasts} onRemove={removeToast} />
    </div>
  );
}
