import { TranscriptionEngine, EnhancementProvider, ModelMetadata, AIConfig } from '../types';
import { DesktopParakeetEngine } from './engines/DesktopParakeetEngine';
import { getDesktopBridge } from './engines/desktopBridge';
import { GeminiProvider } from './providers/GeminiProvider';
import { GroqProvider } from './providers/GroqProvider';
import { AnthropicProvider } from './providers/AnthropicProvider';
import { OpenRouterProvider } from './providers/OpenRouterProvider';
import { QwenProvider } from './providers/QwenProvider';

export class AIOrchestrator {
  private transcribeProviders: TranscriptionEngine[] = [];
  private enhanceProviders: EnhancementProvider[] = [];

  constructor(
    config: AIConfig,
    factories?: {
      createTranscribeProviders?: (config: AIConfig) => TranscriptionEngine[];
      createEnhanceProviders?: (config: AIConfig) => EnhancementProvider[];
    }
  ) {
    if (factories?.createTranscribeProviders) {
      this.transcribeProviders = factories.createTranscribeProviders(config);
    } else {
      // 1. Transcription Priority: local Parakeet (desktop only, S1) -> Groq
      // (Whisper) -> Gemini. The local engine only exists in the Electron
      // build, so the web app keeps its current order (S12). Keys come only
      // from Settings (custom mode). Nothing is read from the environment, so
      // no key can be bundled into the build (S8).
      const desktopBridge = getDesktopBridge();
      if (desktopBridge) {
        this.transcribeProviders.push(new DesktopParakeetEngine(desktopBridge));
      }

      const groqKey = config.useCustomKeys ? config.groqKey : undefined;
      const geminiKey = config.useCustomKeys ? config.geminiKey : undefined;

      if (groqKey) this.transcribeProviders.push(new GroqProvider(groqKey));
      if (geminiKey) this.transcribeProviders.push(new GeminiProvider(geminiKey));
    }

    if (factories?.createEnhanceProviders) {
      this.enhanceProviders = factories.createEnhanceProviders(config);
    } else {
      // 2. Enhancement Priority: Claude -> Qwen -> Gemini -> Groq -> OpenRouter
      // Enhancement always runs in the cloud (S7), even when a local
      // transcription engine is available.
      const geminiKey = config.useCustomKeys ? config.geminiKey : undefined;
      const groqKey = config.useCustomKeys ? config.groqKey : undefined;
      const anthropicKey = config.useCustomKeys ? config.anthropicKey : undefined;
      const qwenKey = config.useCustomKeys ? config.qwenKey : undefined;
      const openRouterKey = config.useCustomKeys ? config.openRouterKey : undefined;

      if (anthropicKey) this.enhanceProviders.push(new AnthropicProvider(anthropicKey));
      if (qwenKey) this.enhanceProviders.push(new QwenProvider(qwenKey, config.qwenModel));
      if (geminiKey) this.enhanceProviders.push(new GeminiProvider(geminiKey));
      if (groqKey) this.enhanceProviders.push(new GroqProvider(groqKey));
      if (openRouterKey)
        this.enhanceProviders.push(new OpenRouterProvider(openRouterKey, config.openRouterModel));
    }
  }

  async transcribe(
    audioBlob: Blob,
    languagePrompt: string
  ): Promise<{ text: string; metadata: ModelMetadata }> {
    let lastError: any;
    for (const provider of this.transcribeProviders) {
      try {
        return await provider.transcribe(audioBlob, languagePrompt);
      } catch (err) {
        console.error(`Provider ${provider.name} failed:`, err);
        lastError = err;
      }
    }
    throw lastError || new Error('No transcription providers available. Check your API keys.');
  }

  async enhance(
    text: string,
    customPrompt?: string
  ): Promise<{ text: string; metadata: ModelMetadata }> {
    let lastError: any;
    for (const provider of this.enhanceProviders) {
      try {
        return await provider.enhance(text, customPrompt);
      } catch (err) {
        console.error(`Provider ${provider.name} failed:`, err);
        lastError = err;
      }
    }
    throw lastError || new Error('No enhancement providers available. Check your API keys.');
  }
}
