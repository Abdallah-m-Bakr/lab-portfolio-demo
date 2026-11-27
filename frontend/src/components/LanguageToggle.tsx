import { useTranslation } from 'react-i18next';
import { Flag } from './flags';
import { useLanguage } from '../app/useLanguage';
import './button.css';

/**
 * LanguageToggle (DESIGN_SYSTEM §7 / §10.1, DR-27): icon-only control that
 * switches ar⇄en without reload; the flag shows the LANGUAGE being switched
 * TO (Union Jack while Arabic active, Saudi flag while English); the
 * accessible name renders the localized action label in the current language;
 * `dir`/title/texts flip inside i18n (no reload), persisted instantly.
 */
export function LanguageToggle(): React.JSX.Element {
  const { t } = useTranslation();
  const { language, toggleLanguage } = useLanguage();

  return (
    <button
      type="button"
      className="lms-btn lms-btn--outline lms-icon-button"
      onClick={toggleLanguage}
      aria-label={language === 'ar' ? t('lang.switchToEn') : t('lang.switchToAr')}
      data-language={language}
    >
      <Flag country={language === 'ar' ? 'gb' : 'sa'} />
    </button>
  );
}
