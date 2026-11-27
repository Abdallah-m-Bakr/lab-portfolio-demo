import { useTranslation } from 'react-i18next';
import type { LocalDayWindow } from '../../lib/dashboard-windows';
import './home.css';

/**
 * Visits bar chart (Phase 05 home, DR-38; reworked per the operator note):
 * one column per submitted local day window. Day labels are formatted from
 * THE SAME instants that were sent to the server, so labels and values stay
 * aligned 1:1 with what was counted. On NARROW phones the long weekday+month
 * label would overflow its 7-column cell — two synchronized label layers fix
 * it for real: the full label owns wide screens, a day-number label owns
 * small viewports via a CSS media query (same data, same aria-label). Bars
 * are focusable list items with localized, informative aria-labels; zero
 * days render the 2px neutral track — never invented activity.
 */

function dayWindowLabel(window: LocalDayWindow, language: 'ar' | 'en'): string {
  const instant = new Date(window.start);
  const formatter = new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    numberingSystem: 'latn',
  });
  return formatter.format(instant);
}

/** Compact day-of-month label for narrow phones (7 tiny columns can't fit
 * the weekday+month text; the aria-label keeps the FULL information). */
function dayShortLabel(window: LocalDayWindow, language: 'ar' | 'en'): string {
  const instant = new Date(window.start);
  const formatter = new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    numberingSystem: 'latn',
  });
  return formatter.format(instant);
}

export function VisitsChart({
  days,
  windowDays,
}: {
  /** Counts, index-aligned with `windowDays` (1:1 with the sent windows). */
  days: number[];
  /** The exact windows that were sent for these counts. */
  windowDays: readonly LocalDayWindow[];
}): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language: 'ar' | 'en' = i18n.language === 'en' ? 'en' : 'ar';
  const maximum = Math.max(1, ...days);

  const cells = days.map((count, index) => {
    const window = windowDays[index];
    if (window === undefined) {
      throw new Error('chart counts must align 1:1 with the submitted day windows');
    }
    const label = dayWindowLabel(window, language);
    const shortLabel = dayShortLabel(window, language);
    const heightPercent = (count / maximum) * 100;
    return {
      key: window.start,
      label,
      shortLabel,
      count,
      heightPercent,
      aria: t('home.chart.valueAria', { day: label, count }),
    };
  });

  const allZero = days.every((count) => count === 0);

  return (
    <section className="lms-home-chart" aria-labelledby="lms-home-chart-title">
      <h2 id="lms-home-chart-title" className="lms-page-header__subtitle" style={{ margin: 0 }}>
        {t('home.chart.title')}
      </h2>
      {allZero ? <p className="lms-home-chart__hint">{t('home.chart.empty')}</p> : null}
      <ul className="lms-home-chart__bars">
        {' '}
        {cells.map((cell) => (
          <li key={cell.key} className="lms-home-chart__cell" tabIndex={0} aria-label={cell.aria}>
            <span
              className="lms-home-chart__count"
              style={{ visibility: cell.count > 0 ? 'visible' : 'hidden' }}
            >
              {cell.count}
            </span>
            <div
              className={
                cell.count > 0 ? 'lms-home-chart__bar' : 'lms-home-chart__bar lms-home-chart__bar--zero'
              }
              style={{ height: `${(cell.count / maximum) * 100}%` }}
            ></div>
            <span className="lms-home-chart__day">{cell.label}</span>
            <span className="lms-home-chart__day-short">{cell.shortLabel}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
