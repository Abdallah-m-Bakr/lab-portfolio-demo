import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { languageDirection, persistLanguage, type Language } from '../i18n';

/**
 * Language behavior for the shell (FR-UI-001, A-04): switching ar⇄en updates
 * `<html lang>`/`<html dir>`, the document title, and all texts WITHOUT any
 * reload; the choice persists in `lms.lang` (restored pre-paint by
 * index.html's boot snippet).
 */

/** Returned by `useLanguage` for the header toggle. */
export function useLanguage(): {
  language: string;
  direction: 'rtl' | 'ltr';
  toggleLanguage: () => void;
} {
  const { i18n, t } = useTranslation();
  const language = i18n.language;

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = languageDirection(language);
    document.title = t('app.title');
  }, [language, t]);

  const toggleLanguage = useCallback(() => {
    const next: Language = language === 'ar' ? 'en' : 'ar';
    persistLanguage(next);
    void i18n.changeLanguage(next);
  }, [i18n, language]);

  return { language, direction: languageDirection(language), toggleLanguage };
}
