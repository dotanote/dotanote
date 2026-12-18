import { OnboardingLanguage } from './languages';

export type ModelRole = 'recommended' | 'faster' | 'accurate';

export interface ModelRecommendation {
  role: ModelRole;
  modelId: string;
  /** A caution shown on the card. */
  note?: string;
}

/**
 * The models to offer for the languages the user dictates in.
 *
 * Parakeet v3 does not know Catalan, so choosing it leaves only the Whisper
 * models, and none of them is faster than Whisper Small. The other order
 * follows the benchmark of the models: Canary is the lightest of the rest and
 * Parakeet Ultra the most accurate.
 */
export function recommendModels(languages: readonly OnboardingLanguage[]): ModelRecommendation[] {
  if (languages.includes('ca')) {
    return [
      { role: 'recommended', modelId: 'whisper-small-int8' },
      {
        role: 'accurate',
        modelId: 'whisper-large-v3-turbo-int8',
        note: 'Slow on Intel Macs without a GPU.',
      },
    ];
  }

  return [
    { role: 'recommended', modelId: 'parakeet-tdt-0.6b-v3-int8' },
    { role: 'faster', modelId: 'canary-180m-flash-int8' },
    { role: 'accurate', modelId: 'parakeet-ultra-int8' },
  ];
}
