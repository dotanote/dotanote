import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultMagicFormats, loadMagicFormats } from '../lib/settings';
import { LocalTranscriber } from '../services/transcription';

const legacy = [
  {
    id: 'default',
    name: 'Executive',
    prompt:
      'Actúa como un asistente ejecutivo experto. Transforma esta transcripción en una nota profesional y estructurada.',
    isDefault: true,
    isPinned: false,
  },
  {
    id: 'formal',
    name: 'Formal',
    prompt: 'Reescribe este texto con un tono altamente profesional, formal y corporativo.',
    isPinned: true,
  },
  {
    id: 'casual',
    name: 'Casual',
    prompt: 'Reescribe este texto con un tono cercano, amigable y conversacional.',
    isPinned: false,
  },
  {
    id: 'puntual',
    name: 'Puntual',
    prompt:
      'Extrae los puntos clave de este texto y preséntalos en una lista de viñetas (bullet points) concisa.',
    isPinned: true,
  },
];

beforeEach(() => localStorage.clear());

describe('English built-in formats', () => {
  it('provides English names and instructions for all built-ins', () => {
    expect(createDefaultMagicFormats().map(({ name, prompt }) => ({ name, prompt }))).toEqual([
      {
        name: 'Executive',
        prompt:
          'Act as an expert executive assistant. Transform this transcript into a professional, structured note. Preserve the original language.',
      },
      {
        name: 'Formal',
        prompt:
          'Rewrite this text in a highly professional, formal, corporate tone. Preserve the original language.',
      },
      {
        name: 'Casual',
        prompt:
          'Rewrite this text in a warm, friendly, conversational tone. Preserve the original language.',
      },
      {
        name: 'Key Points',
        prompt:
          'Extract the key points from this text and present them as a concise bulleted list. Preserve the original language.',
      },
    ]);
  });

  it('upgrades unchanged saved built-ins without changing ids, pins or stored data', () => {
    const saved = JSON.stringify(legacy);
    localStorage.setItem('vnote_formats', saved);
    const formats = loadMagicFormats();
    expect(formats.map((f) => f.prompt)).toEqual(createDefaultMagicFormats().map((f) => f.prompt));
    expect(formats[3].name).toBe('Key Points');
    expect(formats.map((f) => [f.id, f.isPinned, f.isDefault])).toEqual(
      legacy.map((f) => [f.id, f.isPinned, f.isDefault])
    );
    expect(localStorage.getItem('vnote_formats')).toBe(saved);
  });

  it('preserves user-written prompts, renamed formats and custom entries', () => {
    const formats = [
      { ...legacy[0], prompt: 'Mi prompt personalizado.' },
      { ...legacy[3], name: 'Mi formato' },
      { id: 'mine', name: 'Personal', prompt: 'No cambiar.', isPinned: false },
    ];
    localStorage.setItem('vnote_formats', JSON.stringify(formats));
    const loaded = loadMagicFormats();
    expect(loaded[0]).toEqual(formats[0]);
    expect(loaded[1].name).toBe('Mi formato');
    expect(loaded[2]).toEqual(formats[2]);
  });

  it('keeps supported Web Speech recording and language selection working', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const onResult = vi.fn();
    const onEnd = vi.fn();
    const recognition = {
      continuous: false,
      interimResults: false,
      lang: '',
      onresult: (_event: { resultIndex: number; results: { transcript: string }[][] }) => undefined,
      onend: () => undefined,
      start,
      stop,
    };
    const descriptor = Object.getOwnPropertyDescriptor(window, 'SpeechRecognition');
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: class {
        constructor() {
          return recognition;
        }
      },
    });
    try {
      const transcriber = new LocalTranscriber(onResult, onEnd);
      transcriber.setLang('fr-FR');
      transcriber.start();
      recognition.onresult({ resultIndex: 0, results: [[{ transcript: 'Bonjour.' }]] });
      recognition.onend();
      transcriber.stop();
      expect(recognition.lang).toBe('fr-FR');
      expect(start).toHaveBeenCalledTimes(1);
      expect(stop).toHaveBeenCalledTimes(1);
      expect(onResult).toHaveBeenCalledWith('Bonjour.');
      expect(onEnd).toHaveBeenCalledTimes(1);
    } finally {
      if (descriptor) Object.defineProperty(window, 'SpeechRecognition', descriptor);
      else Reflect.deleteProperty(window, 'SpeechRecognition');
    }
  });

  it('reports unavailable Web Speech in English', () => {
    const SpeechRecognition = Object.getOwnPropertyDescriptor(window, 'SpeechRecognition');
    const webkitSpeechRecognition = Object.getOwnPropertyDescriptor(
      window,
      'webkitSpeechRecognition'
    );
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: undefined });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      value: undefined,
    });
    try {
      expect(() => new LocalTranscriber(vi.fn(), vi.fn()).start()).toThrow(
        'Your browser does not support the Web Speech recognition API.'
      );
    } finally {
      if (SpeechRecognition) Object.defineProperty(window, 'SpeechRecognition', SpeechRecognition);
      else Reflect.deleteProperty(window, 'SpeechRecognition');
      if (webkitSpeechRecognition)
        Object.defineProperty(window, 'webkitSpeechRecognition', webkitSpeechRecognition);
      else Reflect.deleteProperty(window, 'webkitSpeechRecognition');
    }
  });
});
