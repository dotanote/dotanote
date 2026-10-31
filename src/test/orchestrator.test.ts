import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { AIOrchestrator } from '../services/AIOrchestrator';
import { TranscriptionEngine, EnhancementProvider, AIConfig } from '../types';
import { GroqProvider } from '../services/providers/GroqProvider';
import { GeminiProvider } from '../services/providers/GeminiProvider';
import { AnthropicProvider } from '../services/providers/AnthropicProvider';
import { QwenProvider } from '../services/providers/QwenProvider';
import { OpenRouterProvider } from '../services/providers/OpenRouterProvider';

function createMockEngine(
  name: string,
  overrides?: Partial<TranscriptionEngine>
): TranscriptionEngine {
  return {
    name,
    transcribe: vi.fn().mockResolvedValue({
      text: 'mocked',
      metadata: { modelName: 'mock', providerName: name },
    }),
    ...overrides,
  };
}

function createMockEnhancer(
  name: string,
  overrides?: Partial<EnhancementProvider>
): EnhancementProvider {
  return {
    name,
    enhance: vi.fn().mockResolvedValue({
      text: 'mocked',
      metadata: { modelName: 'mock', providerName: name },
    }),
    ...overrides,
  };
}

function getTranscribeProviders(orchestrator: AIOrchestrator): TranscriptionEngine[] {
  return (orchestrator as any).transcribeProviders;
}

function getEnhanceProviders(orchestrator: AIOrchestrator): EnhancementProvider[] {
  return (orchestrator as any).enhanceProviders;
}

// The split contracts (task 3.1) are checked at runtime too: a provider that
// only rewrites text must not carry a transcription method, and the
// orchestrator must never register it for transcription.
describe('Split provider contracts (task 3.1-3.3)', () => {
  it('never registers enhancement-only providers for transcription', () => {
    const orchestrator = new AIOrchestrator({
      useCustomKeys: true,
      anthropicKey: 'anthropic-key',
      qwenKey: 'qwen-key',
      geminiKey: 'gemini-key',
      groqKey: 'groq-key',
      openRouterKey: 'openrouter-key',
    });
    expect(getTranscribeProviders(orchestrator).map((provider) => provider.name)).toEqual([
      'Groq',
      'Gemini',
    ]);
    expect(getEnhanceProviders(orchestrator).map((provider) => provider.name)).toEqual([
      'Anthropic',
      'Qwen',
      'Gemini',
      'Groq',
      'OpenRouter',
    ]);
  });

  it('enhancement-only providers do not implement the transcription contract', () => {
    const enhancementOnly = [
      new AnthropicProvider('anthropic-key'),
      new QwenProvider('qwen-key'),
      new OpenRouterProvider('openrouter-key'),
    ];
    for (const provider of enhancementOnly) {
      expect((provider as { transcribe?: unknown }).transcribe).toBeUndefined();
    }
  });

  it('providers that do both implement the transcription and enhancement contracts', () => {
    const both = [new GroqProvider('groq-key'), new GeminiProvider('gemini-key')];
    for (const provider of both) {
      expect(typeof provider.transcribe).toBe('function');
      expect(typeof provider.enhance).toBe('function');
    }
  });
});

describe('Desktop local engine priority (T5.2)', () => {
  function installDesktopBridge() {
    (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
      isDesktop: true,
      transcribe: vi.fn(),
      getModelStatus: vi.fn().mockResolvedValue({
        status: 'ready',
        modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
      }),
      downloadModel: vi.fn(),
      onModelStatus: vi.fn().mockReturnValue(() => undefined),
      onNotice: vi.fn().mockReturnValue(() => undefined),
    };
  }

  afterEach(() => {
    delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
  });

  it('registers the local engine first when the desktop bridge is present', () => {
    installDesktopBridge();

    const orchestrator = new AIOrchestrator({
      useCustomKeys: true,
      groqKey: 'groq-key',
      geminiKey: 'gemini-key',
    });

    expect(getTranscribeProviders(orchestrator).map((provider) => provider.name)).toEqual([
      'Parakeet (Local)',
      'Groq',
      'Gemini',
    ]);
  });

  it('keeps the web order unchanged when there is no desktop bridge', () => {
    const orchestrator = new AIOrchestrator({
      useCustomKeys: true,
      groqKey: 'groq-key',
      geminiKey: 'gemini-key',
    });

    expect(getTranscribeProviders(orchestrator).map((provider) => provider.name)).toEqual([
      'Groq',
      'Gemini',
    ]);
  });

  it('registers only the local engine when no cloud key is entered', () => {
    installDesktopBridge();

    const orchestrator = new AIOrchestrator({ useCustomKeys: true });

    expect(getTranscribeProviders(orchestrator).map((provider) => provider.name)).toEqual([
      'Parakeet (Local)',
    ]);
  });
});

describe('Provider Priority Ordering', () => {
  it('registers Groq then Gemini for transcription when all keys are present', () => {
    const config: AIConfig = {
      useCustomKeys: true,
      groqKey: 'groq-key',
      geminiKey: 'gemini-key',
    };
    const orchestrator = new AIOrchestrator(config);
    const providers = getTranscribeProviders(orchestrator);
    expect(providers).toHaveLength(2);
    expect(providers[0]).toBeInstanceOf(GroqProvider);
    expect(providers[1]).toBeInstanceOf(GeminiProvider);
  });

  it('skips Groq when only Gemini key is present', () => {
    const config: AIConfig = {
      useCustomKeys: true,
      geminiKey: 'gemini-key',
    };
    const orchestrator = new AIOrchestrator(config);
    const providers = getTranscribeProviders(orchestrator);
    expect(providers).toHaveLength(1);
    expect(providers[0]).toBeInstanceOf(GeminiProvider);
  });

  it('registers enhancement providers in correct order when all keys are present', () => {
    const config: AIConfig = {
      useCustomKeys: true,
      anthropicKey: 'anthropic-key',
      qwenKey: 'qwen-key',
      geminiKey: 'gemini-key',
      groqKey: 'groq-key',
      openRouterKey: 'openrouter-key',
    };
    const orchestrator = new AIOrchestrator(config);
    const providers = getEnhanceProviders(orchestrator);
    expect(providers).toHaveLength(5);
    expect(providers[0]).toBeInstanceOf(AnthropicProvider);
    expect(providers[1]).toBeInstanceOf(QwenProvider);
    expect(providers[2]).toBeInstanceOf(GeminiProvider);
    expect(providers[3]).toBeInstanceOf(GroqProvider);
    expect(providers[4]).toBeInstanceOf(OpenRouterProvider);
  });
});

describe('Circuit Breaker Fallback', () => {
  it('returns first provider result when it succeeds', async () => {
    const first = createMockEngine('First');
    const second = createMockEngine('Second');
    const orchestrator = new AIOrchestrator(
      { useCustomKeys: false },
      {
        createTranscribeProviders: () => [first, second],
      }
    );
    const result = await orchestrator.transcribe(new Blob(), 'en');
    expect(result.metadata.providerName).toBe('First');
    expect(first.transcribe).toHaveBeenCalledOnce();
    expect(second.transcribe).not.toHaveBeenCalled();
  });

  it('tries next provider when first fails', async () => {
    const first = createMockEngine('First', {
      transcribe: vi.fn().mockRejectedValue(new Error('First failed')),
    });
    const second = createMockEngine('Second');
    const orchestrator = new AIOrchestrator(
      { useCustomKeys: false },
      {
        createTranscribeProviders: () => [first, second],
      }
    );
    const result = await orchestrator.transcribe(new Blob(), 'en');
    expect(result.metadata.providerName).toBe('Second');
    expect(first.transcribe).toHaveBeenCalledOnce();
    expect(second.transcribe).toHaveBeenCalledOnce();
  });

  it('throws last error when all providers fail', async () => {
    const first = createMockEngine('First', {
      transcribe: vi.fn().mockRejectedValue(new Error('First failed')),
    });
    const second = createMockEngine('Second', {
      transcribe: vi.fn().mockRejectedValue(new Error('Second failed')),
    });
    const orchestrator = new AIOrchestrator(
      { useCustomKeys: false },
      {
        createTranscribeProviders: () => [first, second],
      }
    );
    await expect(orchestrator.transcribe(new Blob(), 'en')).rejects.toThrow('Second failed');
  });
});

describe('No Providers Available', () => {
  it('throws descriptive error when no transcription providers configured', async () => {
    const orchestrator = new AIOrchestrator({ useCustomKeys: false });
    await expect(orchestrator.transcribe(new Blob(), 'en')).rejects.toThrow(
      'No transcription providers available'
    );
  });

  it('throws descriptive error when no enhancement providers configured', async () => {
    const orchestrator = new AIOrchestrator({ useCustomKeys: false });
    await expect(orchestrator.enhance('test')).rejects.toThrow(
      'No enhancement providers available'
    );
  });

  it('throws descriptive error when empty factory list provided', async () => {
    const orchestrator = new AIOrchestrator(
      { useCustomKeys: false },
      {
        createTranscribeProviders: () => [],
      }
    );
    await expect(orchestrator.transcribe(new Blob(), 'en')).rejects.toThrow(
      'No transcription providers available'
    );
  });
});

describe('Error Aggregation', () => {
  it('preserves the last error message when all providers fail', async () => {
    const first = createMockEnhancer('First', {
      enhance: vi.fn().mockRejectedValue(new Error('First error')),
    });
    const second = createMockEnhancer('Second', {
      enhance: vi.fn().mockRejectedValue(new Error('Second error')),
    });
    const orchestrator = new AIOrchestrator(
      { useCustomKeys: false },
      {
        createEnhanceProviders: () => [first, second],
      }
    );
    await expect(orchestrator.enhance('test')).rejects.toThrow('Second error');
  });
});

describe('Config-based Initialization', () => {
  it('produces different provider sets based on config keys', () => {
    const fullConfig: AIConfig = {
      useCustomKeys: true,
      groqKey: 'groq-key',
      geminiKey: 'gemini-key',
    };
    const partialConfig: AIConfig = {
      useCustomKeys: true,
      geminiKey: 'gemini-key',
    };
    const full = new AIOrchestrator(fullConfig);
    const partial = new AIOrchestrator(partialConfig);
    expect(getTranscribeProviders(full)).toHaveLength(2);
    expect(getTranscribeProviders(partial)).toHaveLength(1);
  });

  it('calls factory with provided config', () => {
    const factoryConfig = vi.fn().mockReturnValue([]);
    const config: AIConfig = { useCustomKeys: true, groqKey: 'test' };
    new AIOrchestrator(config, {
      createTranscribeProviders: factoryConfig,
    });
    expect(factoryConfig).toHaveBeenCalledWith(config);
  });
});

describe('Bundled API keys (task 1.5)', () => {
  // Two ways an API key can reach the process:
  //  1. `vi.stubEnv` patches `process.env` and Vitest's live `import.meta.env`
  //     proxy. It does NOT reach `(import.meta as any).env` inside a module,
  //     because the TypeScript cast hides the literal `import.meta.env` that
  //     Vitest's meta-env replacer rewrites.
  //  2. The `VITE_*` variables exported when the test process starts ARE
  //     visible to the module (vite.config.ts exports them in test mode),
  //     because Vite snapshots the environment into `import.meta.env` at
  //     startup. This is the channel that used to leak keys into the bundle,
  //     so it is the one the assertions below must hold against.
  beforeEach(() => {
    vi.stubEnv('VITE_GEMINI_API_KEY', 'env-gemini-key');
    vi.stubEnv('VITE_GROQ_API_KEY', 'env-groq-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('can still read VITE_* keys from the environment (canary for the assertions above)', () => {
    // If this fails, the assertions below would pass for the wrong reason:
    // the module under test would not be able to read the environment at all.
    const startupEnv = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
    expect(startupEnv.VITE_GROQ_API_KEY).toBeTruthy();
    expect(startupEnv.VITE_GEMINI_API_KEY).toBeTruthy();
  });

  it('registers no cloud provider in standard mode, even when env keys exist', async () => {
    const orchestrator = new AIOrchestrator({ useCustomKeys: false });
    expect(getTranscribeProviders(orchestrator)).toHaveLength(0);
    expect(getEnhanceProviders(orchestrator)).toHaveLength(0);
    await expect(orchestrator.transcribe(new Blob(), 'en')).rejects.toThrow(
      'No transcription providers available'
    );
  });

  it('ignores env keys when custom mode has no keys entered', () => {
    const orchestrator = new AIOrchestrator({ useCustomKeys: true });
    expect(getTranscribeProviders(orchestrator)).toHaveLength(0);
    expect(getEnhanceProviders(orchestrator)).toHaveLength(0);
  });

  it('still registers providers from keys entered in Settings', () => {
    const orchestrator = new AIOrchestrator({
      useCustomKeys: true,
      groqKey: 'user-groq-key',
      geminiKey: 'user-gemini-key',
    });
    expect(getTranscribeProviders(orchestrator)).toHaveLength(2);
    expect(getEnhanceProviders(orchestrator)).toHaveLength(2);
  });
});

describe('No bundled API keys in the source (task 1.5 / S8)', () => {
  const srcDir = resolve(process.cwd(), 'src');

  function collectSourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = join(dir, entry.name);
      // Tests are not shipped in the bundle.
      if (entry.isDirectory()) {
        return entry.name === 'test' ? [] : collectSourceFiles(fullPath);
      }
      return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
    });
  }

  it('no source file reads a VITE_* API key from the environment', () => {
    const offenders = collectSourceFiles(srcDir).filter((file) =>
      /VITE_[A-Z_]*API_KEY/.test(readFileSync(file, 'utf-8'))
    );
    expect(offenders.map((file) => relative(srcDir, file))).toEqual([]);
  });
});
