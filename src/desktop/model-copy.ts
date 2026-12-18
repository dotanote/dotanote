/** One line about each model, in plain words. Unknown models just show no line. */
const DESCRIPTIONS: Record<string, string> = {
  'parakeet-tdt-0.6b-v3-int8': 'Fast and accurate. The best choice for most people.',
  'parakeet-ultra-int8': 'Parakeet tuned for even better accuracy.',
  'nemotron-3.5-streaming-560ms-int8': 'Writes while you speak. Coming soon.',
  'whisper-small-int8': 'Small and quick, with support for many languages.',
  'whisper-large-v3-turbo-int8': 'Very accurate in many languages. A bigger download.',
  'whisper-medium-int8': 'A balance of speed and accuracy in many languages.',
  'canary-180m-flash-int8': 'Tiny and fast for English, Spanish, German and French.',
};

export function modelDescription(modelId: string): string {
  return DESCRIPTIONS[modelId] ?? '';
}

/** The languages of the product, in the order the chips show them. */
const LANGUAGE_CHIPS: { code: string; label: string }[] = [
  { code: 'es', label: 'Spanish' },
  { code: 'en', label: 'English' },
  { code: 'ca', label: 'Catalan' },
];

/** The chips of the Spanish, English and Catalan a model can transcribe. */
export function languageChips(languages: string[] | undefined): string[] {
  if (!languages) return [];
  return LANGUAGE_CHIPS.filter((chip) => languages.includes(chip.code)).map((chip) => chip.label);
}

/** Whole megabytes, rounded, as the models list and the delete confirmation say them. */
export function megabytes(bytes: number | undefined): number {
  return bytes ? Math.round(bytes / (1024 * 1024)) : 0;
}
