export type TryItEvent = { type: 'text'; text: string } | { type: 'failed' };

export interface TryItChannel {
  listen: (listener: (event: TryItEvent) => void) => () => void;
  /** True when the Try-it step took the event, so the window does not keep or announce it again. */
  emit: (event: TryItEvent) => boolean;
}

/**
 * How a dictation reaches the Try-it step.
 *
 * The dictation lives in the window shell, whatever step is open. The step
 * listens only while it is on screen.
 */
export function createTryItChannel(): TryItChannel {
  const listeners = new Set<(event: TryItEvent) => void>();

  return {
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event) {
      listeners.forEach((listener) => listener(event));
      return listeners.size > 0;
    },
  };
}

/** The notice of a recording that gave no text: no microphone, or no clear speech. */
export function isRecordingFailure(notice: { type: string; title: string }): boolean {
  return notice.type === 'error' && notice.title === 'Recording Failed';
}
