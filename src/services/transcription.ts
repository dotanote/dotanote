import { ModelMetadata } from '../types';
import { OutputLanguage } from '../lib/output-language';

export type TranscriptionModel = 'gemini' | 'local';

export interface TranscriptionResult {
  text: string;
  enhancedText?: string;
  outputLanguage?: OutputLanguage;
  metadata?: ModelMetadata;
  timestamp: number;
  id: string;
  isPinned?: boolean;
  isEnhancing?: boolean;
}

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

interface SpeechWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
}

export class LocalTranscriber {
  private recognition: SpeechRecognitionInstance | undefined;
  private onResult: (text: string) => void;
  private onEnd: () => void;

  constructor(onResult: (text: string) => void, onEnd: () => void) {
    this.onResult = onResult;
    this.onEnd = onEnd;

    const SpeechRecognition =
      (window as SpeechWindow).SpeechRecognition ||
      (window as SpeechWindow).webkitSpeechRecognition;
    if (SpeechRecognition) {
      this.recognition = new SpeechRecognition();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'es-ES';

      this.recognition.onresult = (event: SpeechResultEvent) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        this.onResult(transcript);
      };

      this.recognition.onend = () => {
        this.onEnd();
      };
    }
  }

  setLang(langCode: string) {
    if (this.recognition) {
      this.recognition.lang = langCode || 'es-ES';
    }
  }

  start() {
    if (this.recognition) {
      this.recognition.start();
    } else {
      throw new Error('Your browser does not support the Web Speech recognition API.');
    }
  }

  stop() {
    if (this.recognition) {
      this.recognition.stop();
    }
  }
}
