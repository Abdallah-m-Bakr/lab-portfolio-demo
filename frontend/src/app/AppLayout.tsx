import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageToggle, Navigation, ThemeToggle } from '../components';
import { useHealth, type HealthDisplayState } from './useHealth';
import './app-layout.css';

const STATUS_CLASS: Record<HealthDisplayState, string> = {
  checking: 'lms-status lms-status--checking',
  ok: 'lms-status lms-status--ok',
  dbDown: 'lms-status lms-status--degraded',
  dbUnknown: 'lms-status lms-status--degraded',
  down: 'lms-status lms-status--down',
};

/**
 * AppLayout (TASK §4.5 / DESIGN_SYSTEM §7): start-side navigation sidebar,
 * topbar hosting the localized brand + health status + the DR-27 icon-only
 * language/theme toggles, and the routed content outlet. Only the layout is
 * provided here — domain screens arrive in Phases 05+.
 */
export function AppLayout(): React.JSX.Element {
  const { t } = useTranslation();
  const health = useHealth();

  return (
    <div className="lms-shell">
      <header className="lms-topbar">
        <span className="lms-topbar__brand">{t('app.title')}</span>
        <span className={STATUS_CLASS[health]} aria-live="polite">
          <span className="lms-status-dot" aria-hidden="true"></span>
          {t('app.apiStatus')}: {t(`status.${health}`)}
        </span>
        <div className="lms-topbar__controls">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>
      <div className="lms-shell__body">
        <Navigation label={t('nav.label')} />
        <main className="lms-main">
          <div className="lms-main__inner">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
