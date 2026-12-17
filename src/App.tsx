import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { Trash2, Check, Globe, ChevronLeft, Upload } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { TranscriptFeed } from './components/TranscriptFeed';
import { StatsDashboard } from './components/StatsDashboard';
import { SettingsWindow } from './components/Settings';
import { DictionaryView } from './components/DictionaryView';
import { ToastContainer, ToastMessage } from './components/Toast';
import {
  AudioSettings,
  DesktopModelStatus,
  GeneralSettings,
  ModelMetadata,
  MagicFormat,
  AIConfig,
} from './types';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import {
  hasTranscriptionKeys,
  loadAIConfig,
  loadGeneralSettings,
  loadAudioSettings,
  saveAudioSettings,
  loadMagicFormats,
} from './lib/settings';
import {
  addHistoryEntry,
  deleteHistoryEntry,
  togglePin as togglePinEntry,
  loadHistory,
  saveHistory,
} from './lib/history';
import { getFormatPrompt } from './lib/magic-format';
import { HintsContext } from './lib/hints';
import { autoExport } from './lib/export';
import { rmsLevel, speechThreshold } from './lib/voice-detection';
import {
  Shortcut,
  ShortcutId,
  keysOf,
  loadShortcuts,
  matchesShortcut,
  releasesShortcut,
  saveShortcuts,
} from './lib/shortcuts';
import { OutputLanguage, withOutputLanguage } from './lib/output-language';
import {
  loadDictionary,
  saveDictionary,
  addDictionaryWord,
  removeDictionaryWord,
  formatDictionaryPrompt,
} from './lib/dictionary';
import {
  LocalTranscriber,
  TranscriptionResult,
  TranscriptionModel,
} from './services/transcription';
import { AIOrchestrator } from './services/AIOrchestrator';
import { getDesktopBridge, isDesktopApp } from './services/engines/desktopBridge';
import { useDesktopModelCatalog } from './services/engines/desktopCatalog';

/** Safari and older Chromium builds the audio context under another name. */
interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

/** The message of a failure, whatever it was thrown as. */
function errorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : '';
}
import {
  DesktopModelMessage,
  createModelStatusFollower,
  describeDesktopModelStatus,
} from './services/engines/desktopStatus';

const LANGUAGES = [
  { id: 'en', label: 'EN', localCode: 'en-US', geminiPrompt: 'inglés' },
  { id: 'es', label: 'ES', localCode: 'es-ES', geminiPrompt: 'español' },
  { id: 'fr', label: 'FR', localCode: 'fr-FR', geminiPrompt: 'francés' },
  { id: 'pt', label: 'PT', localCode: 'pt-BR', geminiPrompt: 'portugués' },
  { id: 'auto', label: 'AUTO', localCode: '', geminiPrompt: 'auto' },
];

/** The capsule position of a language id; Spanish when the id is unknown. */
function languageIndex(id: string): number {
  const index = LANGUAGES.findIndex((language) => language.id === id);
  return index >= 0 ? index : 1;
}

export default function App() {
  const isDesktop = isDesktopApp();
  const { catalog: modelCatalog } = useDesktopModelCatalog();

  // The history shows the name the catalog uses for the model of an entry.
  const modelNames = React.useMemo(() => {
    const names: Record<string, string> = {};
    for (const entry of modelCatalog?.models ?? []) {
      names[entry.modelId] = entry.displayName;
    }
    return names;
  }, [modelCatalog]);
  const [activeView, setActiveView] = useState<'home' | 'settings' | 'dictionary'>('home');
  const [isRecording, setIsRecording] = useState(false);
  const [isMac] = useState(() => navigator.platform.toUpperCase().includes('MAC'));
  const [shortcuts, setShortcuts] = useState<Shortcut[]>(loadShortcuts);
  // Push to talk stops only a recording it started itself. A release that
  // comes while the microphone is still opening stops the recording as soon
  // as it starts.
  const pushToTalkRef = useRef(false);
  const pushToTalkReleasedRef = useRef(false);
  const [currentText, setCurrentText] = useState('');
  const [history, setHistory] = useState<TranscriptionResult[]>(loadHistory);
  const [model] = useState<TranscriptionModel>('gemini');
  const [autoCopy] = useState(true);
  const [generalSettings, setGeneralSettings] = useState<GeneralSettings>(loadGeneralSettings);
  // The recording capsule starts with the default dictation language; a change
  // in the capsule lasts for this session, a new default applies right away.
  const [langIndex, setLangIndex] = useState(() => languageIndex(generalSettings.language));
  const [defaultLanguage, setDefaultLanguage] = useState(generalSettings.language);
  if (generalSettings.language !== defaultLanguage) {
    setDefaultLanguage(generalSettings.language);
    setLangIndex(languageIndex(generalSettings.language));
  }
  const [settingsCategory, setSettingsCategory] = useState('General');
  // The panels open as the General defaults say; toggling them during a
  // session does not change the next start.
  const [sidebarOpen, setSidebarOpen] = useState(generalSettings.defaultSidebarVisible);
  const [dashboardOpen, setDashboardOpen] = useState(generalSettings.defaultDashboardVisible);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [orchestrator, setOrchestrator] = useState<AIOrchestrator | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [modelStatusMessage, setModelStatusMessage] = useState<DesktopModelMessage | null>(null);
  const modelStatusTimerRef = useRef<NodeJS.Timeout | null>(null);
  // The sidebar badge says where the transcription runs, so it follows the
  // state of the on-device model.
  const [localModelReady, setLocalModelReady] = useState(false);

  const [magicFormats, setMagicFormats] = useState<MagicFormat[]>(loadMagicFormats);

  useEffect(() => {
    localStorage.setItem('vnote_formats', JSON.stringify(magicFormats));
  }, [magicFormats]);

  const [aiConfig, setAiConfig] = useState<AIConfig>(loadAIConfig);

  // Cloud transcription only runs when the user entered a key in Settings.
  const hasCloudKeys = hasTranscriptionKeys(aiConfig);

  useEffect(() => {
    localStorage.setItem('vnote_ai_config', JSON.stringify(aiConfig));
  }, [aiConfig]);

  useEffect(() => {
    // Providers use only the keys entered in Settings (custom mode). No key is
    // read from the environment, so none can end up in the bundle.
    setOrchestrator(new AIOrchestrator(aiConfig));
  }, [aiConfig]);

  // Desktop only: report the model download and load progress.
  const showDesktopModelStatus = useCallback(
    (status: DesktopModelStatus) => {
      setLocalModelReady(status.status === 'ready');
      const copy = describeDesktopModelStatus(status, { hasCloudKeys });
      setModelStatusMessage(copy);

      if (modelStatusTimerRef.current) {
        clearTimeout(modelStatusTimerRef.current);
        modelStatusTimerRef.current = null;
      }
      if (status.status === 'ready') {
        // The ready state fades out after a few seconds.
        modelStatusTimerRef.current = setTimeout(() => {
          setModelStatusMessage(null);
          modelStatusTimerRef.current = null;
        }, 4000);
      }
    },
    [hasCloudKeys]
  );

  const addToast = (
    type: ToastMessage['type'],
    title: string,
    description: string,
    links?: ToastMessage['links']
  ) => {
    const id = crypto.randomUUID();
    setToasts((previous) => {
      // The same failure twice in a row would stack two identical toasts.
      const last = previous[previous.length - 1];
      if (
        type === 'error' &&
        last?.type === 'error' &&
        last.title === title &&
        last.description === description
      ) {
        return previous;
      }
      return [...previous, { id, type, title, description, links }];
    });
  };

  // The failures the app detects are shown to the user; the message is the
  // copy they have to act on and the title names what failed.
  const showError = (message: string, title: string) => {
    addToast('error', title, message);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Desktop only: follow the model state and show main-process notices.
  useEffect(() => {
    if (!isDesktop) return;
    const bridge = getDesktopBridge();
    if (!bridge) return;

    let active = true;
    const follower = createModelStatusFollower((status: DesktopModelStatus) => {
      if (active) {
        showDesktopModelStatus(status);
      }
    });

    // The answer to the question can arrive after a change was published, so
    // it only counts when no change came in the meantime.
    bridge
      .getModelStatus()
      .then((status) => follower.applyCurrent(status))
      .catch(() => undefined);
    const unsubscribeStatus = bridge.onModelStatus((status) => follower.publish(status));
    const unsubscribeNotice = bridge.onNotice((notice) => {
      if (!active) return;
      setToasts((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          type: notice.type,
          title: notice.title,
          description: notice.description,
        },
      ]);
    });

    return () => {
      active = false;
      unsubscribeStatus();
      unsubscribeNotice();
    };
  }, [isDesktop, showDesktopModelStatus]);

  // The global shortcut fires while another app is focused, so the handler
  // must always see the latest recording state.
  const toggleRecordingRef = useRef<() => void>(() => undefined);

  // Desktop only: the global dictation shortcut starts and stops recording.
  useEffect(() => {
    if (!isDesktop) return;
    const bridge = getDesktopBridge();
    if (typeof bridge?.onDictationToggle !== 'function') return;

    return bridge.onDictationToggle(() => toggleRecordingRef.current());
  }, [isDesktop]);

  // Hold to talk. The recorder starts asynchronously, so a release that
  // arrives while the microphone is still opening is remembered and applied
  // as soon as the recording exists.
  const recordingRef = useRef(false);
  const startingRef = useRef(false);
  const pendingStopRef = useRef<'stop' | 'cancel' | null>(null);
  const shortcutRef = useRef({
    start: () => undefined as void | Promise<void>,
    stop: (_discard: boolean) => undefined as void,
  });

  useEffect(() => {
    if (!isDesktop) return;
    const bridge = getDesktopBridge();
    const unsubscribers = [
      bridge?.onDictationStart?.(() => void shortcutRef.current.start()),
      bridge?.onDictationStop?.(() => shortcutRef.current.stop(false)),
      bridge?.onDictationCancel?.(() => shortcutRef.current.stop(true)),
    ];

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe?.());
  }, [isDesktop]);

  const [audioSettings, setAudioSettings] = useState<AudioSettings>(loadAudioSettings);

  useEffect(() => {
    saveAudioSettings(audioSettings);
  }, [audioSettings]);

  const generalSettingsRef = useRef(generalSettings);
  useLayoutEffect(() => {
    generalSettingsRef.current = generalSettings;
  }, [generalSettings]);

  useEffect(() => {
    localStorage.setItem('vnote_general_settings', JSON.stringify(generalSettings));
  }, [generalSettings]);

  const [dictionary, setDictionary] = useState<string[]>(loadDictionary);

  useEffect(() => {
    saveDictionary(dictionary);
  }, [dictionary]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  // The recorder reports its last data and its stop after stop() returns, so
  // a discarded recording has to be recognised when those events arrive.
  const discardRecordingRef = useRef(false);
  const localTranscriberRef = useRef<LocalTranscriber | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  // The loudest input level of the current recording, or null when the
  // level cannot be measured (no Web Audio): then nothing is discarded.
  const peakLevelRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const barsRef = useRef<(HTMLDivElement | null)[]>([]);
  const capsuleDotsRef = useRef<(HTMLDivElement | null)[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const stopVisualizer = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(console.error);
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    barsRef.current.forEach((bar) => {
      if (bar) bar.style.transform = 'scaleY(1)';
    });
    capsuleDotsRef.current.forEach((dot) => {
      if (dot) dot.style.height = '4px';
    });
  }, []);

  const setupVisualizer = useCallback((stream: MediaStream) => {
    const AudioContextClass =
      window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioContextClass) return;

    const audioContext = new AudioContextClass();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.7;

    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);

    audioContextRef.current = audioContext;
    analyserRef.current = analyser;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const levelData = new Float32Array(analyser.fftSize);

    const draw = () => {
      if (!analyserRef.current) return;

      analyserRef.current.getByteFrequencyData(dataArray);
      // A suspended context reads silence; only a running one is measured, so
      // an unmeasured recording is never mistaken for a silent one.
      if (audioContext.state === undefined || audioContext.state === 'running') {
        analyserRef.current.getFloatTimeDomainData(levelData);
        peakLevelRef.current = Math.max(peakLevelRef.current ?? 0, rmsLevel(levelData));
      }

      if (barsRef.current[0]) {
        const val = dataArray[10] / 255;
        barsRef.current[0].style.transform = `scaleY(${1 + val * 2.5})`;
      }
      if (barsRef.current[1]) {
        const val = dataArray[30] / 255;
        barsRef.current[1].style.transform = `scaleY(${1 + val * 3.5})`;
      }
      if (barsRef.current[2]) {
        const val = dataArray[50] / 255;
        barsRef.current[2].style.transform = `scaleY(${1 + val * 2.5})`;
      }

      const bins = [5, 10, 15, 20, 25, 30, 35, 40, 45];
      bins.forEach((bin, i) => {
        if (capsuleDotsRef.current[i]) {
          const val = dataArray[bin] / 255;
          capsuleDotsRef.current[i].style.height = `${3 + val * 9}px`;
        }
      });

      animationFrameRef.current = requestAnimationFrame(draw);
    };

    draw();
  }, []);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  // The menu bar enables its "Clear all history" item from this count.
  useEffect(() => {
    getDesktopBridge()?.reportHistoryCount?.(history.length);
  }, [history.length]);

  const clearAllHistory = useCallback(() => setHistory([]), []);

  useEffect(() => {
    if (!isDesktop) return;
    return getDesktopBridge()?.onHistoryCleared?.(clearAllHistory);
  }, [isDesktop, clearAllHistory]);

  const handleClearHistory = () => {
    clearAllHistory();
    void getDesktopBridge()?.clearHistory?.();
  };

  useEffect(() => {
    saveShortcuts(shortcuts);
  }, [shortcuts]);

  // The listeners are registered once and always call the handlers of the
  // latest render, so a shortcut never records with stale state (orchestrator,
  // language, audio settings, dictionary).
  const keyHandlersRef = useRef<{
    down: (e: KeyboardEvent) => void;
    up: (e: KeyboardEvent) => void;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlersRef.current?.down(e);
    const onKeyUp = (e: KeyboardEvent) => keyHandlersRef.current?.up(e);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const pressed = (e: KeyboardEvent, id: ShortcutId) =>
    matchesShortcut(e, keysOf(shortcuts, id), isMac);

  const toggleSettingsCategory = (category: string) => {
    if (activeView === 'settings' && settingsCategory === category) {
      setActiveView('home');
    } else {
      setSettingsCategory(category);
      setActiveView('settings');
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (pressed(e, 'ptt')) {
      e.preventDefault();
      // Holding the keys repeats the event; only the first press records.
      if (!e.repeat && !isRecording && !isProcessing) {
        pushToTalkRef.current = true;
        pushToTalkReleasedRef.current = false;
        void startRecording();
      }
    } else if (pressed(e, 'rec')) {
      e.preventDefault();
      pushToTalkRef.current = false;
      toggleRecording();
    } else if (pressed(e, 'side')) {
      e.preventDefault();
      setSidebarOpen((prev) => !prev);
    } else if (pressed(e, 'dash')) {
      e.preventDefault();
      setDashboardOpen((prev) => !prev);
    } else if (pressed(e, 'focus')) {
      e.preventDefault();
      const isAnyOpen = sidebarOpen || dashboardOpen;
      setSidebarOpen(!isAnyOpen);
      setDashboardOpen(!isAnyOpen);
    } else if (pressed(e, 'settings')) {
      e.preventDefault();
      toggleSettingsCategory('General');
    } else if (pressed(e, 'magic')) {
      e.preventDefault();
      toggleSettingsCategory('Magic Formats');
    }
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    if (pushToTalkRef.current && releasesShortcut(e, keysOf(shortcuts, 'ptt'))) {
      e.preventDefault();
      pushToTalkRef.current = false;
      if (isRecording) {
        void stopRecording();
      } else {
        pushToTalkReleasedRef.current = true;
      }
    }
  };

  useEffect(() => {
    if (isRecording && pushToTalkReleasedRef.current) {
      pushToTalkReleasedRef.current = false;
      void stopRecording();
    }
    // stopRecording is a hoisted declaration of this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording]);

  useLayoutEffect(() => {
    keyHandlersRef.current = { down: handleKeyDown, up: handleKeyUp };
  });

  // The keyboard shortcuts are wired above, so these handlers are hoisted
  // declarations and not constants.
  async function startRecording() {
    if (!orchestrator) {
      showError('The orchestrator is not ready.', 'Recording Failed');
      return;
    }
    setCurrentText('');
    const currentLang = LANGUAGES[langIndex];

    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: audioSettings.deviceId ? { exact: audioSettings.deviceId } : undefined,
          noiseSuppression: audioSettings.noiseSuppression,
          echoCancellation: true,
          autoGainControl: audioSettings.autoGainControl,
        },
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      peakLevelRef.current = null;
      setupVisualizer(stream);
      const speechLevel = speechThreshold(audioSettings.vadSensitivity);

      if (audioSettings.monitoring && audioContextRef.current) {
        const context = audioContextRef.current as AudioContext & {
          setSinkId?: (sinkId: string) => Promise<void>;
        };
        if (audioSettings.outputId && context.setSinkId) {
          context.setSinkId(audioSettings.outputId).catch((err: unknown) => {
            console.error('Output device unavailable:', err);
            addToast(
              'warning',
              'Speaker Unavailable',
              'The selected speaker is not available, so the default one is used.'
            );
          });
        }
        const monitorSource = context.createMediaStreamSource(stream);
        monitorSource.connect(context.destination);
      }

      setRecordingTime(0);
      timerIntervalRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);

      if (model === 'local' && !isDesktop) {
        if (!localTranscriberRef.current) {
          localTranscriberRef.current = new LocalTranscriber(
            (text) => setCurrentText(text),
            () => {
              setIsRecording(false);
              stopVisualizer();
            }
          );
        }
        localTranscriberRef.current.setLang(currentLang.localCode);
        localTranscriberRef.current.start();
      } else {
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        discardRecordingRef.current = false;

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          if (discardRecordingRef.current) {
            discardRecordingRef.current = false;
            audioChunksRef.current = [];
            setIsProcessing(false);
            return;
          }
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          // A recording that never reached the speech level is not sent.
          const peak = peakLevelRef.current;
          if (peak !== null && peak < speechLevel) {
            showError('No clear speech was detected.', 'Recording Failed');
            setIsProcessing(false);
            return;
          }
          try {
            if (!orchestrator) throw new Error('The orchestrator is not ready.');
            const dictPrompt = formatDictionaryPrompt(dictionary);
            const enhancedLangPrompt = dictPrompt
              ? `${dictPrompt}\n\n${
                  currentLang.geminiPrompt === 'auto'
                    ? 'Detect the spoken language and respond in that language.'
                    : `Transcribe in ${currentLang.geminiPrompt}.`
                }`
              : currentLang.geminiPrompt;
            const { text, metadata } = await orchestrator.transcribe(audioBlob, enhancedLangPrompt);
            if (text.trim()) {
              addResult(text, metadata);
            } else {
              showError('No clear speech was detected.', 'Recording Failed');
            }
          } catch (err: unknown) {
            console.error('Transcription failed:', err);
            if (isDesktop) {
              // The local engine reports why it could not run, so the user
              // gets an actionable message instead of the cloud-only copy.
              const message =
                errorMessage(err) ||
                'The local model and the cloud providers could not transcribe this recording.';
              addToast('error', 'Transcription Failed', message);
            } else {
              addToast(
                'warning',
                'Transcription Failed',
                'All cloud providers failed. Switch to Local mode and try recording again.',
                [
                  { label: 'Claude.ai', url: 'https://claude.ai' },
                  { label: 'OpenRouter', url: 'https://openrouter.ai' },
                ]
              );
            }
          } finally {
            setIsProcessing(false);
          }
        };

        mediaRecorder.start();
      }
      recordingRef.current = true;
      setIsRecording(true);
    } catch (err: unknown) {
      console.error('Recording failed:', err);
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      setRecordingTime(0);

      stopVisualizer();
      // The shortcut already believes a recording began; tell it otherwise.
      getDesktopBridge()?.reportDictationState?.('idle');

      showError(
        'The microphone could not be accessed. Please grant the permissions.',
        'Recording Failed'
      );
      console.error(err);
    }
  }

  function stopRecording(discard: boolean = false) {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    if (!discard) {
      setIsProcessing(true);
    }

    if (model === 'local' && !isDesktop) {
      localTranscriberRef.current?.stop();
      if (!discard && currentText.trim()) {
        addResult(currentText);
      }
      setIsProcessing(false);
    } else {
      discardRecordingRef.current = discard;
      mediaRecorderRef.current?.stop();
      if (discard) {
        audioChunksRef.current = [];
        setIsProcessing(false);
      }
    }
    stopVisualizer();
    recordingRef.current = false;
    setIsRecording(false);
    setCurrentText('');
  }

  async function startFromShortcut() {
    if (recordingRef.current || startingRef.current) return;

    startingRef.current = true;
    pendingStopRef.current = null;
    try {
      await startRecording();
    } finally {
      startingRef.current = false;
    }

    const pending = pendingStopRef.current;
    pendingStopRef.current = null;
    if (pending !== null && recordingRef.current) {
      stopRecording(pending === 'cancel');
    }
  }

  function stopFromShortcut(discard: boolean) {
    if (startingRef.current) {
      pendingStopRef.current = discard ? 'cancel' : 'stop';
      return;
    }
    if (recordingRef.current) {
      stopRecording(discard);
    }
  }

  function toggleRecording() {
    if (isRecording) {
      void stopRecording();
    } else {
      void startRecording();
    }
  }

  // A layout effect runs before any later event can arrive, so a second press
  // never reaches the handler of the previous render and starts twice.
  useLayoutEffect(() => {
    toggleRecordingRef.current = toggleRecording;
    shortcutRef.current = { start: startFromShortcut, stop: stopFromShortcut };
  });

  useEffect(() => {
    recordingRef.current = isRecording;
  }, [isRecording]);

  // The menu bar icon follows the recorder, and the main process keeps its
  // Fn state in step with it.
  useEffect(() => {
    if (!isDesktop) return;
    const state = isRecording ? 'recording' : isProcessing ? 'transcribing' : 'idle';
    getDesktopBridge()?.reportDictationState?.(state);
  }, [isDesktop, isRecording, isProcessing]);

  // The main process owns the clipboard on desktop: the window is usually not
  // focused while dictating, and the browser clipboard fails then.
  const insertIntoFocusedApp = async (text: string) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.insertText !== 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }

    try {
      const result = await bridge.insertText(text);
      if (result.reason === 'accessibility') {
        addToast(
          'info',
          'Copied, not pasted',
          'Allow dotanote in System Settings > Privacy & Security > Accessibility to paste into other apps. While running from the repository, allow Electron.'
        );
      } else if (result.reason === 'failed') {
        addToast('error', 'Paste failed', 'The text is in the clipboard. Paste it with Cmd+V.');
      }
    } catch {
      await navigator.clipboard.writeText(text);
    }
  };

  const addResult = (text: string, metadata?: ModelMetadata) => {
    const newEntry = addHistoryEntry([], text, metadata)[0];
    setHistory((prev) => [newEntry, ...prev]);
    setCurrentText('');

    // The recorder's stop handler was created when the recording started, so
    // the export format is read from the latest settings, not this closure.
    autoExport(
      newEntry.text,
      newEntry.timestamp,
      generalSettingsRef.current.autoExportFormat,
      getDesktopBridge()
    ).catch((err: unknown) => {
      console.error('Auto-export failed:', err);
      addToast(
        'error',
        'Auto-Export Failed',
        errorMessage(err) || 'The transcript could not be exported.'
      );
    });

    if (autoCopy) {
      if (isDesktop) {
        void insertIntoFocusedApp(text).catch(() => undefined);
      } else {
        void navigator.clipboard.writeText(text);
      }
      setCopiedId(newEntry.id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleAddDictionaryWord = (word: string) => {
    setDictionary((prev) => addDictionaryWord(prev, word));
  };

  const handleRemoveDictionaryWord = (word: string) => {
    setDictionary((prev) => removeDictionaryWord(prev, word));
  };

  const copyToClipboard = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const deleteResult = (id: string) => {
    setHistory((prev) => deleteHistoryEntry(prev, id));
  };

  const handleTogglePin = (id: string) => {
    setHistory((prev) => togglePinEntry(prev, id));
  };

  const handleOutputLanguageChange = (id: string, language: OutputLanguage) => {
    setHistory((previous) =>
      previous.map((entry) =>
        entry.id === id && !entry.isEnhancing && !entry.enhancedText
          ? { ...entry, outputLanguage: language }
          : entry
      )
    );
  };

  const handleEnhance = async (id: string, formatId?: string) => {
    const item = history.find((h) => h.id === id);
    if (!item || item.enhancedText || item.isEnhancing || !orchestrator) return;

    setHistory((prev) => prev.map((h) => (h.id === id ? { ...h, isEnhancing: true } : h)));

    try {
      const customPrompt = withOutputLanguage(
        getFormatPrompt(magicFormats, formatId),
        item.outputLanguage
      );

      const { text, metadata } = await orchestrator.enhance(item.text, customPrompt);
      setHistory((prev) =>
        prev.map((h) =>
          h.id === id
            ? {
                ...h,
                enhancedText: text,
                metadata: metadata,
                isEnhancing: false,
              }
            : h
        )
      );

      if (autoCopy) {
        void navigator.clipboard.writeText(text);
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
      }
    } catch (err: unknown) {
      console.error('Error enhancing transcription:', err);
      setHistory((prev) => prev.map((h) => (h.id === id ? { ...h, isEnhancing: false } : h)));

      const message = errorMessage(err).toLowerCase();
      const isQuota = message.includes('quota') || message.includes('429');

      addToast(
        'error',
        isQuota ? 'Quota Exceeded' : 'Enhancement Failed',
        isQuota ? 'Your provider tokens are depleted.' : 'All cloud enhancers failed to respond.',
        [
          { label: 'Claude.ai', url: 'https://claude.ai' },
          { label: 'Qwen', url: 'https://openrouter.ai/models/qwen/qwen-2.5-72b-instruct' },
        ]
      );
    }
  };

  const handleFileUpload = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      showError('The file is too large. Maximum 10MB (about 2 minutes).', 'Upload Failed');
      return;
    }

    const validExtensions = [
      '.mp3',
      '.wav',
      '.m4a',
      '.aac',
      '.ogg',
      '.opus',
      '.flac',
      '.webm',
      '.amr',
    ];
    const isAudio =
      file.type.startsWith('audio/') ||
      file.type === 'video/ogg' ||
      validExtensions.some((ext) => file.name.toLowerCase().endsWith(ext));

    if (!isAudio) {
      showError('Unsupported format. Please upload audio files only.', 'Upload Failed');
      return;
    }

    if (!orchestrator) {
      showError('The orchestrator is not ready.', 'Upload Failed');
      return;
    }

    setIsProcessingFile(true);

    try {
      const currentLang = LANGUAGES[langIndex];
      const dictPrompt = formatDictionaryPrompt(dictionary);
      const enhancedLangPrompt = dictPrompt
        ? `${dictPrompt}\n\n${
            currentLang.geminiPrompt === 'auto'
              ? 'Detect the spoken language and respond in that language.'
              : `Transcribe in ${currentLang.geminiPrompt}.`
          }`
        : currentLang.geminiPrompt;
      const { text, metadata } = await orchestrator.transcribe(file, enhancedLangPrompt);
      if (text.trim()) {
        addResult(text, metadata);
      } else {
        showError('No clear speech was detected in the file.', 'Upload Failed');
      }
    } catch (err: unknown) {
      showError(errorMessage(err) || 'The audio file could not be processed.', 'Upload Failed');
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <HintsContext.Provider value={generalSettings.showHints}>
      <div
        className="h-screen overflow-hidden bg-[#0a0a0a] text-white font-sans flex"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileUpload(file);
          }}
          accept="audio/*,.ogg,.opus,.m4a,.aac,.mp3,.wav,.webm"
          className="hidden"
        />
        <Sidebar
          isOpen={sidebarOpen}
          setIsOpen={setSidebarOpen}
          onNavigate={setActiveView}
          aiConfig={aiConfig}
          localModelReady={localModelReady}
        />

        <main className="flex-1 flex overflow-hidden relative">
          {activeView === 'settings' ? (
            <SettingsWindow
              onClose={() => setActiveView('home')}
              audioSettings={audioSettings}
              setAudioSettings={setAudioSettings}
              generalSettings={generalSettings}
              setGeneralSettings={setGeneralSettings}
              magicFormats={magicFormats}
              setMagicFormats={setMagicFormats}
              aiConfig={aiConfig}
              setAiConfig={setAiConfig}
              initialCategory={settingsCategory}
              onCategoryChange={setSettingsCategory}
              shortcuts={shortcuts}
              setShortcuts={setShortcuts}
              isMac={isMac}
              isBusy={isRecording || isProcessing}
              historyCount={history.length}
              onClearHistory={handleClearHistory}
            />
          ) : activeView === 'dictionary' ? (
            <DictionaryView
              words={dictionary}
              onAdd={handleAddDictionaryWord}
              onRemove={handleRemoveDictionaryWord}
              onClose={() => setActiveView('home')}
            />
          ) : (
            <>
              <TranscriptFeed
                history={history}
                isRecording={isRecording}
                toggleRecording={toggleRecording}
                onPin={handleTogglePin}
                onDelete={deleteResult}
                onCopy={copyToClipboard}
                onEnhance={(id, formatId) => void handleEnhance(id, formatId)}
                onOutputLanguageChange={handleOutputLanguageChange}
                copiedId={copiedId}
                onUploadClick={() => fileInputRef.current?.click()}
                isProcessingFile={isProcessingFile}
                magicFormats={magicFormats}
                modelNames={modelNames}
              />
              <AnimatePresence mode="wait">
                {dashboardOpen ? (
                  <motion.div
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: 320, opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: 'easeInOut' }}
                    className="h-full"
                  >
                    <StatsDashboard setIsOpen={setDashboardOpen} history={history} />
                  </motion.div>
                ) : (
                  <motion.button
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setDashboardOpen(true)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 p-2 bg-[#151619] border border-white/5 rounded-l-full text-white/50 hover:text-white z-10 shadow-lg"
                  >
                    <ChevronLeft size={16} />
                  </motion.button>
                )}
              </AnimatePresence>
            </>
          )}
        </main>

        <AnimatePresence>
          {isDragging && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] bg-purple-500/10 backdrop-blur-sm border-2 border-dashed border-purple-500 rounded-xl flex items-center justify-center m-4 pointer-events-none"
            >
              <div className="bg-[#141414] p-8 rounded-2xl shadow-2xl flex flex-col items-center gap-4 border border-white/10">
                <div className="w-20 h-20 bg-purple-500/20 rounded-full flex items-center justify-center">
                  <Upload size={40} className="text-purple-400" />
                </div>
                <h2 className="text-2xl font-bold text-white">Drop your audio here</h2>
                <p className="text-white/50 text-sm text-center max-w-xs">
                  Supports MP3, WAV, M4A, OGG, OPUS (WhatsApp)
                  <br />
                  Maximum 10MB
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Local model status (desktop only): spinner while it works, a
          static dot when it is ready, nothing when it failed. */}
        <AnimatePresence>
          {isDesktop && modelStatusMessage && (
            <motion.div
              key="model-status"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-x-0 bottom-16 z-50 flex justify-center"
            >
              <div
                role="status"
                className="flex items-center gap-2 rounded-full border border-white/10 bg-[#151619] px-3 py-1.5 text-xs text-white/70 shadow-[0_8px_32px_rgba(0,0,0,0.8)]"
              >
                {modelStatusMessage.indicator === 'spinner' && (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-white/80 motion-reduce:hidden"
                    />
                    <span
                      aria-hidden="true"
                      className="hidden h-2 w-2 animate-pulse rounded-full bg-white/70 motion-reduce:block"
                    />
                  </>
                )}
                {modelStatusMessage.indicator === 'dot' && (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-green-400" />
                )}
                <span>{modelStatusMessage.message}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center justify-center">
          <motion.div
            layout
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className={cn(
              'flex items-center justify-center overflow-hidden transition-colors cursor-pointer',
              isRecording || isProcessing
                ? 'bg-[#0a0a0a] rounded-full border border-white/10 h-8 px-1 w-56 shadow-[0_8px_32px_rgba(0,0,0,0.8)]'
                : 'bg-transparent h-8 w-16'
            )}
            onClick={() => {
              if (!isRecording && !isProcessing) toggleRecording();
            }}
          >
            <AnimatePresence mode="wait">
              {isRecording || isProcessing ? (
                <motion.div
                  key="recording"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.1 }}
                  className="flex gap-3 items-center px-1 w-full justify-between"
                >
                  <div className="relative group shrink-0">
                    <button
                      aria-label="Change language"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isProcessing) setLangIndex((prev) => (prev + 1) % LANGUAGES.length);
                      }}
                      disabled={isProcessing}
                      className={cn(
                        'w-6 h-6 rounded-full bg-[#1a1a1a] flex items-center justify-center text-white/80 transition-colors border border-white/5',
                        isProcessing ? 'opacity-50 cursor-not-allowed' : 'hover:bg-white/10'
                      )}
                    >
                      {LANGUAGES[langIndex].id === 'auto' ? (
                        <Globe size={12} />
                      ) : (
                        <span className="text-[8px] font-mono font-bold">
                          {LANGUAGES[langIndex].label}
                        </span>
                      )}
                    </button>
                    {!isProcessing && generalSettings.showHints && (
                      <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 px-2 py-1 bg-[#1a1a1a] border border-white/10 rounded text-[10px] text-white/70 whitespace-nowrap opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-75">
                        Change language
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <motion.div
                      animate={isProcessing ? { opacity: 0.3 } : { opacity: [1, 0.3, 1] }}
                      transition={isProcessing ? {} : { repeat: Infinity, duration: 1.5 }}
                      className={cn(
                        'w-1.5 h-1.5 rounded-full shadow-[0_0_8px_rgba(239,68,68,0.8)]',
                        isProcessing ? 'bg-red-500/50 shadow-none' : 'bg-red-500'
                      )}
                    />
                    <span
                      className={cn(
                        'font-mono text-xs tracking-wider transition-colors',
                        isProcessing ? 'text-white/50' : 'text-white'
                      )}
                    >
                      {formatTime(recordingTime)}
                    </span>
                  </div>

                  <div className="flex gap-[2px] items-center h-4 shrink-0">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                      <div
                        key={i}
                        ref={(el) => {
                          capsuleDotsRef.current[i] = el;
                        }}
                        className={cn(
                          'w-[2px] rounded-full transition-all duration-75 ease-out',
                          isProcessing ? 'bg-red-500/30' : 'bg-red-500'
                        )}
                        style={{ height: '3px' }}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1 border-l border-white/10 pl-2 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isProcessing) stopRecording(true);
                      }}
                      disabled={isProcessing}
                      className={cn(
                        'w-6 h-6 flex items-center justify-center rounded-full transition-colors',
                        isProcessing ? 'opacity-50 cursor-not-allowed' : 'hover:bg-white/10'
                      )}
                    >
                      <Trash2
                        size={12}
                        className={cn(
                          isProcessing ? 'text-white/30' : 'text-white/50 hover:text-red-400'
                        )}
                      />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isProcessing) stopRecording(false);
                      }}
                      disabled={isProcessing}
                      className="w-6 h-6 flex items-center justify-center transition-colors"
                    >
                      {isProcessing ? (
                        <div className="relative flex items-center justify-center">
                          <div className="w-1.5 h-1.5 bg-green-400 rounded-full shadow-[0_0_5px_rgba(74,222,128,0.5)]" />
                          <div className="absolute w-2 h-2 bg-green-400 rounded-full animate-ping opacity-75" />
                        </div>
                      ) : (
                        <Check
                          size={14}
                          className="text-green-400 hover:text-green-300 transition-colors"
                        />
                      )}
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="idle"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-1.5 opacity-80 hover:opacity-100 transition-opacity"
                >
                  <div className="w-1.5 h-1.5 bg-white/40 rounded-full shrink-0" />
                  <div className="h-1 w-6 bg-white/20 rounded-full" />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>

        <ToastContainer messages={toasts} onRemove={removeToast} />
      </div>
    </HintsContext.Provider>
  );
}
