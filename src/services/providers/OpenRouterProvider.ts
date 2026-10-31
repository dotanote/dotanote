import { EnhancementProvider, ModelMetadata } from '../../types';

export class OpenRouterProvider implements EnhancementProvider {
  name = 'OpenRouter';
  private apiKey: string;
  private modelName: string;

  constructor(apiKey: string, modelName: string = 'meta-llama/llama-3.1-70b-instruct:free') {
    this.apiKey = apiKey;
    this.modelName = modelName;
  }

  // OpenRouter routes chat models only, so this provider is enhancement-only
  // (task 3.2).
  async enhance(
    text: string,
    customPrompt?: string
  ): Promise<{ text: string; metadata: ModelMetadata }> {
    const prompt = customPrompt
      ? `${customPrompt}\n\nTRANSCRIPT: "${text}"`
      : `Act as an expert executive assistant. Transform this transcript into a professional, structured note. TRANSCRIPT: "${text}"`;

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'HTTP-Referer': 'https://dotanote.app', // Optional but helps OpenRouter
        'X-Title': 'dotanote',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.modelName,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        `OpenRouter Enhancement failed: ${errorData.error?.message || response.statusText}`
      );
    }

    const data = await response.json();
    return {
      text: data.choices[0]?.message?.content || text,
      metadata: { modelName: this.modelName, providerName: this.name },
    };
  }
}
