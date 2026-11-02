export const OUTPUT_LANGUAGES = [
  { id: 'original', label: 'Original', code: null },
  { id: 'en', label: 'English', code: 'EN' },
  { id: 'es', label: 'Spanish', code: 'ES' },
  { id: 'fr', label: 'French', code: 'FR' },
  { id: 'pt', label: 'Portuguese', code: 'PT' },
] as const;

export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number]['id'];

export function outputLanguage(value: unknown): (typeof OUTPUT_LANGUAGES)[number] {
  return OUTPUT_LANGUAGES.find((language) => language.id === value) ?? OUTPUT_LANGUAGES[0];
}

export function nextOutputLanguage(value: unknown): OutputLanguage {
  const index = OUTPUT_LANGUAGES.indexOf(outputLanguage(value));
  return OUTPUT_LANGUAGES[(index + 1) % OUTPUT_LANGUAGES.length].id;
}

export function withOutputLanguage(prompt: string | undefined, value: unknown): string {
  const language = outputLanguage(value);
  const instruction =
    language.id === 'original'
      ? 'Preserve the original language of the transcript.'
      : `Write the result in ${language.label}.`;
  return [
    prompt || 'Transform this transcript into a professional, structured note.',
    `Output language: ${instruction} This output language takes precedence over any language instruction in the format. Return only the formatted text.`,
  ].join('\n\n');
}
