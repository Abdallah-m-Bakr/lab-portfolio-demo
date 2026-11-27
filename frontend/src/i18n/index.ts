import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readStoredString, STORAGE_KEYS, writeStoredString } from '../lib/storage';
import ar from './ar.json';
import en from './en.json';

/**
 * i18n infrastructure (FR-UI-001/002, TASK §4.3): Arabic default RTL,
 * English LTR; all user-facing strings live in the central `ar.json`/`en.json`
 * resources only; the choice persists in `localStorage` (`lms.lang`) and
 * switching updates `dir`/texts/dates without any reload. Locale-bound
 * formatting helpers live in `./formatters`.
 */

export const DEFAULT_LANGUAGE = 'ar';
export type Language = 'ar' | 'en';
export const LANGUAGES: readonly Language[] = ['ar', 'en'];

function readStoredLanguage(): Language {
  const stored = readStoredString(STORAGE_KEYS.language, LANGUAGES, DEFAULT_LANGUAGE);
  return stored === 'en' ? 'en' : 'ar';
}

export function persistLanguage(language: Language): void {
  writeStoredString(STORAGE_KEYS.language, language);
}

export function languageDirection(language: string): 'rtl' | 'ltr' {
  return language === 'ar' ? 'rtl' : 'ltr';
}

/** Locale identifier used for `Intl.*` formatting (DESIGN_SYSTEM §4). */
export function languageLocale(language: string): string {
  return language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
}

i18next.use(initReactI18next).init({
  resources: {
    ar: { translation: ar },
    en: { translation: en },
  },
  lng: readStoredLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  initImmediate: false,
  interpolation: { escapeValue: false },
});

export default i18next;
