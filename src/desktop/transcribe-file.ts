import { useCallback, useEffect, useRef, useState } from 'react';

import { decodeBlobToMono16k, TARGET_SAMPLE_RATE } from '../lib/audio';
import { splitAtQuietPoints } from '../lib/audio-chunks';
import { DictationBridge, keepRecordingAudio, modelUnavailableMessage } from '../lib/desktop-dictation';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { ModelMetadata } from '../types';

/** The longest file; it is also the longest audio the app keeps for a note. */
export const MAX_FILE_SECONDS = 10 * 60;

/**
 * Files above this are refused before they are decoded. Decoding turns the
 * file into 32-bit samples at its own sample rate, and a 10-minute 16-bit
 * stereo wav at 48 kHz is already 115 MB, so nothing above 200 MB can be a
 * file within the limit that is worth the memory of decoding it.
 */
export const MAX_FILE_BYTES = 200 * 1024 * 1024;

const SUPPORTED_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.webm'];

/** For a file without a usable extension. */
const SUPPORTED_MIME = /^audio\/(mpeg|mp3|wav|x-wav|wave|mp4|x-m4a|m4a|aac|ogg|opus|flac|x-flac|webm)$/;

export const SUPPORTED_FORMATS_LABEL = 'mp3, wav, m4a, aac, ogg, opus, flac or webm';

export type FileProgress =
  | { step: 'decoding' }
  | { step: 'transcribing'; part: number; parts: number };

export type FileTranscriptionState =
  | { phase: 'idle' }
  | { phase: 'working'; fileName: string; progress: FileProgress }
  | { phase: 'done'; fileName: string; id: string }
  | { phase: 'error'; message: string };

interface FileInfo {
  name: string;
  type: string;
  size: number;
}

/** The reason a file cannot be transcribed, judged without reading it; null when it can. */
export function checkAudioFile(file: FileInfo): string | null {
  const name = file.name.toLowerCase();
  const supported =
    SUPPORTED_EXTENSIONS.some((extension) => name.endsWith(extension)) ||
    (!/\.[a-z0-9]+$/.test(name) && SUPPORTED_MIME.test(file.type));

  if (!supported) {
    return `Unsupported file. Use ${SUPPORTED_FORMATS_LABEL}.`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `This file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB, which is more than ${MAX_FILE_SECONDS / 60} minutes of audio.`;
  }
  return null;
}

function formatLength(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

export interface FileTranscriptionDeps {
  bridge: DictationBridge;
  /** Mono 16 kHz samples of the file; the Web Audio decoder by default. */
  decode?: (blob: Blob) => Promise<Float32Array>;
  /** Called with the transcript to keep; returns the id of the new note. */
  addEntry: (text: string, metadata: ModelMetadata) => string;
  onRecordingSaved?: (id: string) => void;
  onProgress?: (progress: FileProgress) => void;
}

/**
 * Transcribes an audio file with the local model and keeps it as a note, with
 * its audio, like a dictation. Throws an error whose message is meant for the
 * user; nothing is added to the history unless the whole file succeeded.
 */
export async function transcribeAudioFile(file: File, deps: FileTranscriptionDeps): Promise<string> {
  const refusal = checkAudioFile(file);
  if (refusal) throw new Error(refusal);

  const status = await deps.bridge.getModelStatus();
  if (status.status !== 'ready') throw new Error(modelUnavailableMessage(status));

  deps.onProgress?.({ step: 'decoding' });
  let samples: Float32Array;
  try {
    samples = await (deps.decode ?? ((blob: Blob) => decodeBlobToMono16k(blob)))(file);
  } catch (failure) {
    console.error('Decoding the file failed:', failure);
    throw new Error('This file could not be read as audio.', { cause: failure });
  }
  if (samples.length === 0) throw new Error('This file does not contain any audio.');

  const seconds = samples.length / TARGET_SAMPLE_RATE;
  if (seconds > MAX_FILE_SECONDS) {
    throw new Error(
      `This file is ${formatLength(seconds)} long. The limit is ${MAX_FILE_SECONDS / 60} minutes.`
    );
  }

  const chunks = splitAtQuietPoints(samples);
  const texts: string[] = [];
  let metadata: ModelMetadata | null = null;

  for (const [index, chunk] of chunks.entries()) {
    deps.onProgress?.({ step: 'transcribing', part: index + 1, parts: chunks.length });
    const result = await deps.bridge.transcribe(chunk);
    if (result.cancelled) throw new Error('The transcription was cancelled.');
    metadata = result.metadata;
    if (result.text.trim()) texts.push(result.text.trim());
  }

  if (texts.length === 0 || metadata === null) {
    throw new Error('No clear speech was detected in this file.');
  }

  const id = deps.addEntry(texts.join(' '), metadata);
  await keepRecordingAudio(deps.bridge, id, samples, deps.onRecordingSaved);
  return id;
}

interface FileTranscriptionOptions {
  addEntry: (text: string, metadata: ModelMetadata) => string;
  onRecordingSaved?: (id: string) => void;
  /** A dictation is recording or being transcribed. */
  blocked: boolean;
}

/**
 * The file transcription of the window. It lives above the pages, so leaving
 * the Transcript page does not stop it or lose its result.
 */
export function useFileTranscription(options: FileTranscriptionOptions) {
  const [state, setState] = useState<FileTranscriptionState>({ phase: 'idle' });
  const latest = useRef(options);
  const running = useRef(false);

  useEffect(() => {
    latest.current = options;
  });

  const start = useCallback(async (files: readonly File[]) => {
    if (running.current || latest.current.blocked) return;

    if (files.length !== 1) {
      setState({ phase: 'error', message: 'Drop one file at a time.' });
      return;
    }

    const bridge = getDesktopBridge();
    if (!bridge) return;

    const [file] = files;
    running.current = true;
    setState({ phase: 'working', fileName: file.name, progress: { step: 'decoding' } });

    try {
      const id = await transcribeAudioFile(file, {
        bridge,
        decode: (blob) => decodeBlobToMono16k(blob),
        addEntry: (text, metadata) => latest.current.addEntry(text, metadata),
        onRecordingSaved: (saved) => latest.current.onRecordingSaved?.(saved),
        onProgress: (progress) => setState({ phase: 'working', fileName: file.name, progress }),
      });
      setState({ phase: 'done', fileName: file.name, id });
    } catch (failure) {
      console.error('Transcribing the file failed:', failure);
      setState({
        phase: 'error',
        message:
          failure instanceof Error && failure.message
            ? failure.message
            : 'The local model could not transcribe this file.',
      });
    } finally {
      running.current = false;
    }
  }, []);

  return { state, start };
}

/**
 * Stops the window from opening a dropped file, which is what the browser
 * does with a file dropped outside a drop zone.
 */
export function preventFileNavigation(target: Window): () => void {
  const block = (event: Event) => event.preventDefault();
  target.addEventListener('dragover', block);
  target.addEventListener('drop', block);
  return () => {
    target.removeEventListener('dragover', block);
    target.removeEventListener('drop', block);
  };
}
