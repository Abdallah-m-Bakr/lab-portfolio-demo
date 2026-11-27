import { Icon, Moon, Sun } from './icons';
import { useTheme } from '../theme/ThemeProvider';
import { useTranslation } from 'react-i18next';
import './button.css';

/**
 * ThemeToggle (DESIGN_SYSTEM §7 / §10.1, DR-27): icon-only control showing the
 * glyph of the mode being switched to (Moon → dark while light, Sun → light
 * while dark); state exposed via `aria-pressed`; the accessible name is the
 * localized action label in the CURRENT language. Persisted instantly.
 */
export function ThemeToggle(): React.JSX.Element {
  const { theme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="lms-btn lms-btn--outline lms-icon-button"
      onClick={toggleTheme}
      aria-pressed={theme === 'dark'}
      aria-label={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
    >
      <Icon icon={theme === 'dark' ? Sun : Moon} size="md" />
    </button>
  );
}
