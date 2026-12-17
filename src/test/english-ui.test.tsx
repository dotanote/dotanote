import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

import { TranscriptFeed } from '../components/TranscriptFeed';
import { SettingsWindow } from '../components/Settings';
import { AIConfig, AudioSettings, GeneralSettings, MagicFormat } from '../types';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';

const MAGIC_FORMATS: MagicFormat[] = [
  {
    id: 'default',
    name: 'Executive',
    prompt: 'Turn the transcript into an executive note.',
    isDefault: true,
    isPinned: true,
  },
  { id: 'formal', name: 'Formal', prompt: 'Rewrite it in a formal tone.', isPinned: true },
];

const SETTINGS_PROPS = {
  onClose: () => undefined,
  audioSettings: {
    noiseSuppression: true,
    autoGainControl: true,
    vadSensitivity: 50,
    monitoring: false,
  } as AudioSettings,
  setAudioSettings: vi.fn(),
  generalSettings: {
    language: 'es',
    autoExportFormat: 'none',
    showHints: true,
    defaultSidebarVisible: true,
    defaultDashboardVisible: true,
  } as GeneralSettings,
  setGeneralSettings: vi.fn(),
  magicFormats: MAGIC_FORMATS,
  setMagicFormats: vi.fn(),
  aiConfig: { useCustomKeys: false } as AIConfig,
  setAiConfig: vi.fn(),
  shortcuts: DEFAULT_SHORTCUTS,
  setShortcuts: vi.fn(),
  isMac: true,
  initialCategory: 'Magic Formats',
};

/** The Spanish copy the English UI replaced. */
const SPANISH_COPY = [
  'Subir archivo de audio (Max 10MB)',
  'Subir Audio',
  'Procesando...',
  'Procesando archivo de audio...',
  'Extrayendo texto y aplicando formato mágico.',
  'Presiona "Start Recording" o arrastra un archivo de audio aquí.',
  '¿Qué es el Magic Format?',
  'Son instrucciones personalizadas',
  'El formato por defecto siempre está activo',
  'Fijar en el menú rápido',
  'Prompt (Instrucciones para la IA)',
  'Escribe las instrucciones aquí...',
  'Puedes fijar un máximo de 3 formatos',
];

function renderFeed(options: { isProcessingFile?: boolean } = {}) {
  return render(
    <TranscriptFeed
      history={[]}
      isRecording={false}
      toggleRecording={() => undefined}
      onPin={() => undefined}
      onDelete={() => undefined}
      onCopy={() => undefined}
      onEnhance={() => undefined}
      copiedId={null}
      onUploadClick={() => undefined}
      isProcessingFile={options.isProcessingFile ?? false}
      magicFormats={MAGIC_FORMATS}
    />
  );
}

/** Every piece of copy the user can read: text, tooltips and placeholders. */
function renderedCopy(container: HTMLElement): string {
  const parts = [container.textContent ?? ''];
  for (const element of container.querySelectorAll('[title]')) {
    parts.push(element.getAttribute('title') ?? '');
  }
  for (const element of container.querySelectorAll('[placeholder]')) {
    parts.push(element.getAttribute('placeholder') ?? '');
  }
  return parts.join('\n');
}

beforeEach(() => {
  // jsdom has no media devices; the audio section asks for them.
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
});

describe('the English UI', () => {
  it('names the upload button and the empty state in English', () => {
    renderFeed();

    expect(screen.getByText('Upload Audio')).toBeInTheDocument();
    expect(screen.getByTitle('Upload an audio file (max 10MB)')).toBeInTheDocument();
    expect(
      screen.getByText('Press "Start Recording" or drop an audio file here.')
    ).toBeInTheDocument();
  });

  it('names the processing state in English', () => {
    renderFeed({ isProcessingFile: true });

    expect(screen.getByText('Processing...')).toBeInTheDocument();
    expect(screen.getByText('Processing audio file...')).toBeInTheDocument();
    expect(screen.getByText('Extracting text and applying the magic format.')).toBeInTheDocument();
  });

  it('explains the Magic Format in English', () => {
    render(<SettingsWindow {...SETTINGS_PROPS} />);

    expect(screen.getByText('What is the Magic Format?')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Custom instructions (prompts) that tell the AI how to rewrite your transcriptions. You can pin up to 3 formats to reach them quickly from the dropdown of each note.'
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText('Prompt (Instructions for the AI)')).toHaveLength(
      MAGIC_FORMATS.length
    );
    expect(screen.getAllByPlaceholderText('Write the instructions here...')).toHaveLength(
      MAGIC_FORMATS.length
    );
  });

  it('names the general language choices in English', () => {
    render(<SettingsWindow {...SETTINGS_PROPS} initialCategory="General" />);
    expect(screen.getByText('Spanish')).toBeInTheDocument();
    expect(screen.queryByText('Español')).not.toBeInTheDocument();
  });

  it('keeps no Spanish copy in the touched UI', () => {
    const feed = renderFeed({ isProcessingFile: true });
    const settings = render(<SettingsWindow {...SETTINGS_PROPS} />);

    const copy = [renderedCopy(feed.container), renderedCopy(settings.container)].join('\n');

    expect(SPANISH_COPY.filter((spanish) => copy.includes(spanish))).toEqual([]);
  });
});
