import {
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronRight,
  Cloud,
  FileAudio,
  Home,
  Info,
  LifeBuoy,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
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
import { Panel, loadPanelOpen, savePanelOpen } from './panel-state';
import { loadSettingsOpen, saveSettingsOpen } from './sidebar-state';
import { dictationStatus } from './dictation-status';
import { footerStatus, hasNoModel, isTransient } from './model-status';
import { AboutPage } from './pages/AboutPage';
import { AdvancedPage } from './pages/AdvancedPage';
import { CloudPage } from './pages/CloudPage';
import { GeneralPage } from './pages/GeneralPage';
import { HelpPage } from './pages/HelpPage';
import { DictionaryPage } from './pages/DictionaryPage';
import { HistoryPage } from './pages/HistoryPage';
import { TranscriptPage } from './pages/TranscriptPage';
import { ModelsPage } from './pages/ModelsPage';
import { Assistant } from './onboarding/Assistant';
import { PermissionsScreen } from './onboarding/PermissionsScreen';
import { clearStep } from './onboarding/progress';
import { createTryItChannel, isRecordingFailure } from './onboarding/try-it';
import { useGate } from './onboarding/useGate';
import { StatsPanel } from './StatsPanel';
import { useFileTranscription } from './transcribe-file';
import { RecordButton } from './RecordButton';
import { PanelToggle, Wordmark } from './ui';
import { isMac } from './platform';
import {
  WindowActionId,
  displayWindowKeys,
  useWindowShortcutKeys,
  useWindowShortcuts,
} from './window-shortcuts';

type SectionId = 'home' | 'dictionary' | 'transcript' | 'general' | 'models' | 'advanced' | 'help' | 'about' | 'cloud';

interface NavItem {
  id: SectionId;
  label: string;
  icon: ComponentType<{ size?: number }>;
}

const TOP_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'dictionary', label: 'Dictionary', icon: BookOpen },
  { id: 'transcript', label: 'Transcript', icon: FileAudio },
];

const SETTINGS_NAV: NavItem[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'models', label: 'Models', icon: Boxes },
  { id: 'advanced', label: 'Advanced', icon: SlidersHorizontal },
];

const CLOUD_NAV: NavItem = { id: 'cloud', label: 'Cloud & Magic Format', icon: Cloud };
const HELP_NAV: NavItem = { id: 'help', label: 'Help', icon: LifeBuoy };
const ABOUT_NAV: NavItem = { id: 'about', label: 'About', icon: Info };

/** How often the models are asked again while one is installing or the list is open. */
const CATALOG_POLL_MS = 1000;

/** The toasts only change when one comes or goes, so a poll never restarts their timers. */
const Toasts = memo(ToastContainer);

function NavButton({
  item,
  active,
  compact = false,
  onSelect,
}: {
  item: NavItem;
  active: boolean;
  /** An icon alone, for the rail the sidebar folds into. */
  compact?: boolean;
  onSelect: () => void;
}) {
  const Icon = item.icon;
  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        aria-label={compact ? item.label : undefined}
        title={compact ? item.label : undefined}
        onClick={onSelect}
        className={cn(
          compact
            ? 'mx-auto flex h-9 w-9 items-center justify-center rounded-lg'
            : 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm',
          active ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-canvas hover:text-ink'
        )}
      >
        <Icon size={16} />
        {!compact && item.label}
      </button>
    </li>
  );
}

/** The window of the desktop app: Home, Dictionary and the Settings sections. */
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
  const [section, setSection] = useState<SectionId>('home')
  const [settingsOpen, setSettingsOpen] = useState(loadSettingsOpen);
  const [sidebarOpen, setSidebarOpen] = useState(() => loadPanelOpen('sidebar'));
  const [statsOpen, setStatsOpen] = useState(() => loadPanelOpen('stats'));
  const [experimental, setExperimental] = useState(loadExperimentalCloud);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [info, setInfo] = useState<DesktopAppInfo | null>(null);
  const [aiConfig, setAiConfig] = useState<AIConfig>(loadAIConfig);
  const [magicFormats, setMagicFormats] = useState<MagicFormat[]>(loadMagicFormats);
  const [pickRequested, setPickRequested] = useState(false);
  const [exportRequested, setExportRequested] = useState(false);

  const app = useAppSettings();
  const dictation = useDictationSettings();
  const permissions = usePermissions();
  const history = useTranscriptHistory();

  // The Try-it step of the assistant listens here while it is open.
  const [tryIt] = useState(createTryItChannel);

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

  // A dictation made in the Try-it step is shown there; it is not a note to keep.
  const { state: dictationState, toggle: toggleDictation } = useDesktopDictation({
    addEntry: (text, metadata) =>
      tryIt.emit({ type: 'text', text }) ? undefined : history.add(text, metadata),
    onRecordingSaved: history.refreshAudio,
    notify: (notice) => {
      if (isRecordingFailure(notice) && tryIt.emit({ type: 'failed' })) return;
      notify(notice);
    },
  });

  const fileTranscription = useFileTranscription({
    addEntry: history.add,
    onRecordingSaved: history.refreshAudio,
    blocked: dictationState !== 'idle',
  });

  const gate = useGate({ app, catalog, historyCount: history.entries.length });
  const windowShortcuts = useWindowShortcuts();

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
  const wantsPolling =
    section === 'models' ||
    gate.screen === 'assistant' ||
    (catalog?.models.some(isTransient) ?? false);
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
  const settingsNav = [...SETTINGS_NAV, ...(experimental ? [CLOUD_NAV] : []), HELP_NAV, ABOUT_NAV];
  const active = [...TOP_NAV, ...settingsNav].some((item) => item.id === section)
    ? section
    : 'general';

  const changeSettingsOpen = (open: boolean) => {
    saveSettingsOpen(open);
    setSettingsOpen(open);
  };

  const changePanelOpen = (panel: Panel, open: boolean) => {
    savePanelOpen(panel, open);
    (panel === 'sidebar' ? setSidebarOpen : setStatsOpen)(open);
  };
  const modelLine = footerStatus(catalog);
  const footer = dictationStatus({
    footer: modelLine,
    state: dictationState,
    settings: dictation.settings,
    mac: isMac(),
  });
  const noModel = hasNoModel(catalog);

  const runSetupAgain = async () => {
    clearStep();
    await app.update({ onboardingCompleted: false });
  };

  const runWindowAction = (id: WindowActionId) => {
    switch (id) {
      case 'go-home':
        setSection('home');
        break;
      case 'go-dictionary':
        setSection('dictionary');
        break;
      case 'go-settings':
        setSection('general');
        changeSettingsOpen(true);
        break;
      case 'open-file':
        setSection('transcript');
        setPickRequested(true);
        break;
      case 'export-all':
        // With nothing to export the shortcut does not even change the page.
        if (history.entries.length === 0 || typeof bridge?.exportNotes !== 'function') break;
        setSection('home');
        setExportRequested(true);
        break;
      case 'toggle-sidebar':
        changePanelOpen('sidebar', !sidebarOpen);
        break;
      case 'toggle-panels': {
        // Either one open means the user wants the room back; only with both closed does it open them.
        const open = !(sidebarOpen || statsOpen);
        changePanelOpen('sidebar', open);
        changePanelOpen('stats', open);
        break;
      }
      case 'toggle-stats':
        changePanelOpen('stats', !statsOpen);
        break;
    }
  };

  useWindowShortcutKeys({
    enabled: gate.screen === 'app',
    shortcuts: windowShortcuts.shortcuts,
    onAction: runWindowAction,
  });

  const clearPickRequest = useCallback(() => setPickRequested(false), []);
  const clearExportRequest = useCallback(() => setExportRequested(false), []);
  const exportKeys = windowShortcuts.shortcuts.find((item) => item.id === 'export-all')?.keys;

  if (gate.screen !== 'app') {
    return (
      <div className="h-screen bg-canvas text-ink">
        {gate.screen === 'assistant' && (
          <Assistant
            app={app}
            catalog={catalog}
            refreshCatalog={refresh}
            dictationState={dictationState}
            tryIt={tryIt}
            onFinished={() => setSection('home')}
          />
        )}
        {gate.screen === 'permissions' && <PermissionsScreen onDone={gate.dismissPermissions} />}
        <Toasts messages={toasts} onRemove={removeToast} />
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Sections"
          className={cn(
            'relative shrink-0 border-r border-line bg-sidebar',
            sidebarOpen ? 'w-48 px-2' : 'w-12 px-1.5'
          )}
        >
          {sidebarOpen ? <Wordmark /> : <div className="h-16" />}
          <ul className="space-y-0.5">
            {TOP_NAV.map((item) => (
              <NavButton
                key={item.id}
                item={item}
                active={active === item.id}
                compact={!sidebarOpen}
                onSelect={() => setSection(item.id)}
              />
            ))}
          </ul>

          <div role="separator" className={cn('my-3 border-t border-line', sidebarOpen && 'mx-3')} />

          {sidebarOpen ? (
            <>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSection('general');
                    changeSettingsOpen(true);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-muted hover:bg-canvas hover:text-ink"
                >
                  <Settings size={16} />
                  Settings
                </button>
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-label={settingsOpen ? 'Collapse settings' : 'Expand settings'}
                  onClick={() => changeSettingsOpen(!settingsOpen)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
                >
                  {settingsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              </div>
              {settingsOpen && (
                <ul className="ml-4 mt-0.5 space-y-0.5 border-l border-line pl-1.5">
                  {settingsNav.map((item) => (
                    <NavButton
                      key={item.id}
                      item={item}
                      active={active === item.id}
                      onSelect={() => setSection(item.id)}
                    />
                  ))}
                </ul>
              )}
            </>
          ) : (
            <ul className="space-y-0.5">
              {settingsNav.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={active === item.id}
                  compact
                  onSelect={() => setSection(item.id)}
                />
              ))}
            </ul>
          )}

          {/* Last in the page order, so the pages come first for the keyboard; it sits on the top edge. */}
          <div className={cn('absolute top-4', sidebarOpen ? 'right-2' : 'left-1/2 -translate-x-1/2')}>
            <PanelToggle
              icon={sidebarOpen ? PanelLeftClose : PanelLeftOpen}
              label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              expanded={sidebarOpen}
              onClick={() => changePanelOpen('sidebar', !sidebarOpen)}
            />
          </div>
        </nav>

        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          {active === 'general' && (
            <GeneralPage
              app={app}
              dictation={dictation}
              permissions={permissions}
              noModel={noModel}
              onOpenModels={() => setSection('models')}
              windowShortcuts={windowShortcuts}
            />
          )}
          {/* The pill sticks to the bottom of the scrolling area and takes its own height at the end of the
              list, so the last note is never under it. */}
          {active === 'home' && (
            <div className="flex min-h-full flex-col">
              <div className="flex-1">
                <HistoryPage
                  entries={history.entries}
                  modelNames={modelNames}
                  onDelete={history.remove}
                  onPin={history.pin}
                  onClear={history.clearAll}
                  audio={history.audio}
                  exportRequested={exportRequested}
                  onExportRequestHandled={clearExportRequest}
                  exportKeys={exportKeys && displayWindowKeys(exportKeys, isMac())}
                  magicFormat={
                    experimental
                      ? { formats: magicFormats, onEnhance: (id, formatId) => void enhance(id, formatId) }
                      : undefined
                  }
                />
              </div>
              <div className="pointer-events-none sticky bottom-0 flex justify-center pb-4 pt-6">
                <div className="pointer-events-auto">
                  <RecordButton
                    state={dictationState}
                    // A model that is missing or still loading would only fail the recording.
                    disabled={modelLine.tone !== 'ok'}
                    onToggle={toggleDictation}
                  />
                </div>
              </div>
            </div>
          )}
          {active === 'dictionary' && <DictionaryPage app={app} />}
          {active === 'transcript' && (
            <TranscriptPage
              state={fileTranscription.state}
              blockedReason={
                dictationState === 'idle'
                  ? null
                  : 'A dictation is in progress. Drop the file when it ends.'
              }
              onFiles={(files) => void fileTranscription.start(files)}
              onShowNote={() => setSection('home')}
              pickRequested={pickRequested}
              onPickHandled={clearPickRequest}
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
          {active === 'help' && <HelpPage />}
          {active === 'about' && (
            <AboutPage info={info} catalog={catalog} onRunSetup={() => void runSetupAgain()} />
          )}
        </main>

        <StatsPanel
          entries={history.entries}
          open={statsOpen}
          onToggle={() => changePanelOpen('stats', !statsOpen)}
        />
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
            {footer.detail && <span> · {footer.detail}</span>}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {info && <span>v{info.version}</span>}
        </div>
      </footer>

      <Toasts messages={toasts} onRemove={removeToast} />
    </div>
  );
}
