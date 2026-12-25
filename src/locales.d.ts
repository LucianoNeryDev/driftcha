import type { DriftchaMessages } from './index.js';

export type LocaleName = 'en' | 'de' | 'es' | 'fr' | 'it' | 'pt';

/** Translated UI strings, for the `messages` option. */
export const LOCALES: Readonly<Record<LocaleName, Readonly<DriftchaMessages>>>;

/** The key of `LOCALES` that fits a language tag (`'pt-BR'` → `'pt'`); `'en'` when none does. */
export function matchLocale(tag?: string | null): LocaleName;
