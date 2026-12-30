import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DictationFlow,
  DictationNotice,
  DictationRecorder,
  createDictationFlow,
} from '../lib/desktop-dictation';
import { decodeBlobToMono16k } from '../lib/audio';
import { createMicRecorder } from '../lib/mic-recorder';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { DictationState, ModelMetadata } from '../types';

interface DesktopDictationOptions {
  addEntry: (text: string, metadata: ModelMetadata) => string | void;
  onRecordingSaved?: (id: string) => void;
  notify: (notice: DictationNotice) => void;
  /** The microphone; the real one unless a test provides another. */
  createRecorder?: () => DictationRecorder;
  decode?: (blob: Blob) => Promise<Float32Array>;
}

/**
 * Connects the dictation flow to the global shortcut of the main process.
 *
 * The listeners are registered once and always call the latest callbacks, so
 * a shortcut never records with stale state.
 */
export function useDesktopDictation(options: DesktopDictationOptions): {
  state: DictationState;
  /** Starts or stops a recording, as the shortcut does. */
  toggle: () => void;
} {
  const [state, setState] = useState<DictationState>('idle');
  const latest = useRef(options);
  const flowRef = useRef<DictationFlow | null>(null);

  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const flow = createDictationFlow({
      bridge,
      createRecorder: () =>
        latest.current.createRecorder?.() ??
        createMicRecorder(undefined, { onLevel: (level) => bridge.reportDictationLevel?.(level) }),
      decode: (blob) => (latest.current.decode ?? decodeBlobToMono16k)(blob),
      addEntry: (text, metadata) => latest.current.addEntry(text, metadata),
      onRecordingSaved: (id) => latest.current.onRecordingSaved?.(id),
      notify: (notice) => latest.current.notify(notice),
      onStateChange: setState,
    });
    flowRef.current = flow;

    const unsubscribers = [
      bridge.onDictationToggle?.(() => void flow.toggle()),
      bridge.onDictationStart?.(() => void flow.start()),
      bridge.onDictationStop?.(() => void flow.stop(false)),
      bridge.onDictationCancel?.(() => void flow.stop(true)),
    ];

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe?.());
      flow.dispose();
      flowRef.current = null;
    };
  }, []);

  const toggle = useCallback(() => void flowRef.current?.toggle(), []);

  return { state, toggle };
}
