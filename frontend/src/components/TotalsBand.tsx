import { useTranslation } from 'react-i18next';
import { formatMoney } from '../i18n/formatters';
import type { Language } from '../i18n';
import type { VisitTotals } from '../api/visits';
import './totals-band.css';

/**
 * State-driven totals band (wave FR-UX-002/DR-52/DR-53): every slot renders
 * EXACTLY what the server derived — the visit total's source and state come
 * from the envelope, so an unresolved (partial) total shows a truthful amber
 * notice (unpriced items AND no manual total → payments blocked) instead of a
 * silently zero; a manual total is labeled as approved, never as "derived".
 * Settlements appear in their own slot — NEVER under "paid" (DR-19).
 */

export function useLanguage(): Language {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? 'en' : 'ar';
}

/** Small state chip for tables/list rows ('partial' | 'manual' | nothing). */
export function TotalStateBadge({ totals }: { totals: VisitTotals }): React.JSX.Element | null {
  const { t } = useTranslation();
  if (totals.totalState === 'partial') {
    return <span className="lms-total-chip lms-total-chip--partial">{t('totalsBand.partialChip')}</span>;
  }
  if (totals.totalSource === 'manual') {
    return <span className="lms-total-chip lms-total-chip--manual">{t('totalsBand.manualChip')}</span>;
  }
  return null;
}

/**
 * Outstanding-balance table cell (completion DR-66): a POSITIVE remaining
 * balance is visually emphasized (strong weight + warning color + soft pill)
 * so open amounts are identifiable at a glance in BOTH themes and languages;
 * a settled (zero) balance renders muted. The value is always the exact
 * server-derived money string — never a client recomputation.
 */
export function OutstandingCell({ value }: { value: string }): React.JSX.Element {
  const { t } = useTranslation();
  const language = useLanguage();
  const due = value !== '0.00';
  return (
    <span
      className={`lms-outstanding ${due ? 'lms-outstanding--due' : 'lms-outstanding--settled'}`}
      title={due ? t('totalsBand.outstandingDueTitle') : t('totalsBand.outstandingSettledTitle')}
    >
      {formatMoney(value, language)}
    </span>
  );
}

export interface TotalsBandProps {
  totals: VisitTotals;
}

export function TotalsBand({ totals }: TotalsBandProps): React.JSX.Element {
  const { t } = useTranslation();
  const language = useLanguage();
  const partial = totals.totalState === 'partial';

  return (
    <div className={`lms-totals-band${partial ? ' lms-totals-band--partial' : ''}`}>
      <div className="lms-totals-band__grid">
        <div>
          <p className="lms-kpi-card__label">{t('totalsBand.visitTotal')}</p>
          <p className="lms-kpi-card__value">
            <span>
              {formatMoney(totals.visitTotal, language)}{' '}
              <span className="lms-kpi-card__currency">{t('currency.label')}</span>
            </span>
            <span className="lms-total-chip-row">
              <TotalStateBadge totals={totals} />
            </span>
          </p>
        </div>
        <div>
          <p className="lms-kpi-card__label">{t('totalsBand.paid')}</p>
          <p className="lms-kpi-card__value">
            {formatMoney(totals.paid, language)}{' '}
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        </div>
        <div>
          <p className="lms-kpi-card__label">{t('totalsBand.settled')}</p>
          <p className="lms-kpi-card__value">
            {formatMoney(totals.settled, language)}{' '}
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        </div>
        <div>
          <p className="lms-kpi-card__label">{t('totalsBand.outstanding')}</p>
          <p className="lms-kpi-card__value">
            {formatMoney(totals.outstanding, language)}{' '}
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        </div>
      </div>
      {partial ? (
        <p className="lms-totals-band__hint" role="note">
          {t('totalsBand.partialHint')}
        </p>
      ) : null}
    </div>
  );
}
