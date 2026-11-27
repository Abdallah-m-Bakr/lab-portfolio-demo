import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../i18n/formatters';
import type { Language } from '../../i18n';
import './home.css';

/**
 * KPI grid (Phase 05 home, DR-37): six server-computed figures. Every money
 * value is the API's exact string formatted for display — the frontend NEVER
 * sums or derives monetary figures client-side; counts render as-is (plain
 * integers, `latn` digits arrive from the API data itself).
 */

export interface HomeOverview {
  customersTotal: number;
  visitsToday: number;
  analysesCount: number;
  collectedToday: string;
  collectedInRange: string;
  outstandingTotal: string;
}

export function KpiGrid({ overview }: { overview: HomeOverview }): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';

  const countKeys: Array<{ key: string; value: number }> = [
    { key: 'customers', value: overview.customersTotal },
    { key: 'visitsToday', value: overview.visitsToday },
    { key: 'analyses', value: overview.analysesCount },
  ];
  const moneyKeys: Array<{ key: string; value: string }> = [
    { key: 'collectedToday', value: overview.collectedToday },
    { key: 'collectedInRange', value: overview.collectedInRange },
    { key: 'outstanding', value: overview.outstandingTotal },
  ];

  return (
    <div className="lms-home-kpis" role="list">
      {countKeys.map((item) => (
        <div key={item.key} className="lms-kpi-card" role="listitem">
          <p className="lms-kpi-card__label">{t(`home.kpis.${item.key}`)}</p>
          <p className="lms-kpi-card__value" role="status">
            {item.value}
          </p>
        </div>
      ))}
      {moneyKeys.map((item) => (
        <div key={item.key} className="lms-kpi-card" role="listitem">
          <p className="lms-kpi-card__label">{t(`home.kpis.${item.key}`)}</p>
          <p className="lms-kpi-card__value lms-kpi-card__value--money" role="status">
            <span>{formatMoney(item.value, language)}</span>
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        </div>
      ))}
    </div>
  );
}
