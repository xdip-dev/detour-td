import { en } from './en';
import { fr } from './fr';
import type { Texts } from './fr';

export const LOCALES = ['fr', 'en'] as const;
export type Locale = typeof LOCALES[number];

export const TEXTS: Record<Locale, Texts> = { fr, en };

const STORAGE_KEY = 'detour-td:locale';

/** The remembered choice if there is one, otherwise the first browser language we support, otherwise English. */
export function pickLocale(stored: string | null, browserLanguages: readonly string[]): Locale {
  const candidates = [stored, ...browserLanguages].map(language => language?.toLowerCase().split('-')[0]);
  for (const candidate of candidates) {
    const locale = LOCALES.find(supported => supported === candidate);
    if (locale) return locale;
  }
  return 'en';
}

// Storage access throws when the browser blocks it; the choice then lasts for the visit only.
export function initialLocale(): Locale {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch { /* storage blocked */ }
  return pickLocale(stored, navigator.languages);
}

export function rememberLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch { /* storage blocked */ }
}
