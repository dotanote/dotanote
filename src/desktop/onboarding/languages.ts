export type OnboardingLanguage = 'es' | 'en' | 'ca';

/** The languages of the product, in the order the assistant lists them. */
export const ONBOARDING_LANGUAGES: { code: OnboardingLanguage; label: string }[] = [
  { code: 'es', label: 'Spanish' },
  { code: 'en', label: 'English' },
  { code: 'ca', label: 'Catalan' },
];

const FALLBACK: OnboardingLanguage[] = ['en'];

/**
 * The languages to tick at first, from the locales of the system (`es-ES`,
 * `ca`, ...). A system in another language gets English, because the window
 * is in English and at least one language is required.
 */
export function preselectLanguages(locales: readonly string[]): OnboardingLanguage[] {
  const bases = new Set(locales.map((locale) => locale.split(/[-_]/)[0].toLowerCase()));
  const selected = ONBOARDING_LANGUAGES.filter(({ code }) => bases.has(code)).map(({ code }) => code);

  return selected.length > 0 ? selected : [...FALLBACK];
}

/** The reason a choice cannot be used, or null when it can. */
export function validateLanguages(selected: readonly OnboardingLanguage[]): string | null {
  return selected.length === 0 ? 'Pick at least one language.' : null;
}
