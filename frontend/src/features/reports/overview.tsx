import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Card,
  ErrorState,
  PageHeader,
  PeriodPicker,
  Skeleton,
  Table,
  type DateRangeValue,
  type TableColumn,
} from '../../components';
import { getReportsOverview, type AnalysisAggregateRow } from '../../api/reports';
import { describeApiError } from '../../api/errorMapping';
import { formatMoney } from '../../i18n/formatters';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { useLanguage } from '../../components/TotalsBand';
import type { Language } from '../../i18n';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import type { ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import './reports.css';
/**
 * Operational overview (wave FR-UX-007): ONE period control drives every
 * figure, each under its OWN labeled axis — the visit window (visitAt) drives
 * visits / billed / paid / settled / outstanding, the same calendar window on
 * the paidAt axis drives "collected", `newCustomers` counts customer creation
 * inside the window, and the per-analysis block names its own unpriced count
 * so revenue is never zero-substituted (DR-53). `wholeSet` shows the whole
 * open-outstanding total so the window figure is never read as the grand one.
 */

const EMPTY_RANGE: DateRangeValue = { from: '', to: '' };

export function OverviewView(): React.JSX.Element {
  const { t } = useTranslation();
  const language: Language = useLanguage();

  const [draft, setDraft] = useState<DateRangeValue>(EMPTY_RANGE);
  const [applied, setApplied] = useState<DateRangeValue>(EMPTY_RANGE);

  useEffect(() => {
    const complete = draft.from !== '' && draft.to !== '' && draft.from <= draft.to;
    const cleared = draft.from === '' && draft.to === '';
    if ((!complete && !cleared) || (draft.from === applied.from && draft.to === applied.to)) {
      return undefined;
    }
    const timer = window.setTimeout(() => setApplied(draft), 300);
    return () => window.clearTimeout(timer);
  }, [draft, applied]);

  const mapped = useMemo(() => {
    if (applied.from === '' || applied.to === '') {
      return undefined;
    }
    return {
      from: toIsoDayStart(applied.from),
      to: toIsoDayEnd(applied.to),
    };
  }, [applied]);

  const overviewQuery = useQuery({
    queryKey: ['reports', 'overview', mapped?.from ?? 'all', mapped?.to ?? 'all'],
    queryFn: () =>
      getReportsOverview({
        visitFrom: mapped?.from,
        visitTo: mapped?.to,
        payFrom: mapped?.from,
        payTo: mapped?.to,
      }),
  });

  // ---- Export (export wave): snapshot of the LOADED overview -------------
  // One request already carries every figure (no pagination here), so the
  // payload reuses the cached query data; the title is the view's own heading
  // and the meta names the applied window exactly as the on-screen note does.
  // Declared BEFORE the error early-return so hook order stays stable.
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    // Reuse the loaded snapshot when present; a click during the initial
    // load fetches the SAME one-shot request instead of failing.
    const snapshot =
      overviewQuery.data?.data ??
      (
        await getReportsOverview({
          visitFrom: mapped?.from,
          visitTo: mapped?.to,
          payFrom: mapped?.from,
          payTo: mapped?.to,
        })
      ).data;
    const money = (value: string): string => `${formatMoney(value, language)} ${t('currency.label')}`;
    const metaLines = [
      buildPeriodMetaLine({ range: applied, language, t }),
      buildRowsLine(snapshot.operations.analyses.topAnalyses.length, t),
      t('reportsScreen.overview.wholeSetNote', {
        amount: formatMoney(snapshot.wholeSet.outstandingTotal, language),
      }),
      buildGeneratedLine(language, t),
    ];
    return {
      dir: language === 'ar' ? 'rtl' : 'ltr',
      title: t('reportsScreen.overview.heading'),
      meta: metaLines,
      blocks: [
        {
          kind: 'kv',
          caption: t('reportsScreen.overview.visitAxis'),
          entries: [
            [t('reportsScreen.overview.visitCount'), String(snapshot.visitAxis.visitCount)],
            [t('reportsScreen.overview.totalBilled'), money(snapshot.visitAxis.totalBilled)],
            [t('reportsScreen.overview.totalPaid'), money(snapshot.visitAxis.totalPaid)],
            [t('reportsScreen.overview.totalSettled'), money(snapshot.visitAxis.totalSettled)],
            [t('reportsScreen.overview.totalOutstanding'), money(snapshot.visitAxis.totalOutstanding)],
          ],
        },
        {
          kind: 'kv',
          caption: t('reportsScreen.overview.paymentAxis'),
          entries: [[t('reportsScreen.overview.totalCollected'), money(snapshot.paymentAxis.totalCollected)]],
          note: t('reportsScreen.overview.paymentAxisNote'),
        },
        {
          kind: 'kv',
          caption: t('reportsScreen.overview.operations'),
          entries: [
            [t('reportsScreen.overview.newCustomers'), String(snapshot.operations.newCustomers)],
            [
              t('reportsScreen.overview.distinctAnalyses'),
              String(snapshot.operations.analyses.distinctAnalyses),
            ],
            [t('reportsScreen.overview.itemsCount'), String(snapshot.operations.analyses.itemsCount)],
            [t('reportsScreen.overview.unpricedItems'), String(snapshot.operations.analyses.unpricedItems)],
            [t('reportsScreen.overview.revenueTotal'), money(snapshot.operations.analyses.revenueTotal)],
          ],
        },
        {
          kind: 'table',
          caption: t('reportsScreen.analyses.heading'),
          columns: [
            { key: 'name', header: t('reportsScreen.analyses.columns.name') },
            { key: 'count', header: t('reportsScreen.analyses.columns.count'), numeric: true },
            { key: 'pricedCount', header: t('reportsScreen.analyses.columns.pricedCount'), numeric: true },
            { key: 'revenue', header: t('reportsScreen.analyses.columns.revenue'), numeric: true },
          ],
          rows: snapshot.operations.analyses.topAnalyses.map((row) => [
            row.name,
            String(row.count),
            String(row.pricedCount),
            formatMoney(row.revenue, language),
          ]),
          emptyText: t('reportsScreen.analyses.empty'),
        },
      ],
    };
  }, [applied, mapped?.from, mapped?.to, language, overviewQuery.data, t]);

  const exporter = useExportActions({
    rootId: 'report-overview-export-root',
    filename: 'reports-overview',
    build: buildExportPayload,
  });

  if (overviewQuery.isError) {
    return (
      <div className="lms-report-view">
        <PageHeader
          title={t('reportsScreen.overview.heading')}
          subtitle={t('reportsScreen.overview.axisHint')}
        />
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(overviewQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void overviewQuery.refetch()}
        />
      </div>
    );
  }

  const data = overviewQuery.data?.data;
  const visitAxis = data?.visitAxis;
  const operations = data?.operations;
  const wholeSet = data?.wholeSet;

  return (
    <div className="lms-report-view">
      <PageHeader
        title={t('reportsScreen.overview.heading')}
        subtitle={t('reportsScreen.overview.axisHint')}
        actions={
          <PrintPdfActions
            busy={exporter.busy}
            onPrint={exporter.print}
            onDownloadPdf={exporter.downloadPdf}
          />
        }
      />

      <p className="lms-report-meta lms-print-keep lms-applied-note">
        {mapped === undefined
          ? t('dateRange.appliedAllTime')
          : t('dateRange.appliedRange', { from: applied.from, to: applied.to })}
      </p>

      <Card className="lms-report-filters lms-print-hide">
        <PeriodPicker
          ariaLabel={t('reportsScreen.overview.quickPeriods')}
          labels={{
            today: t('dateRange.presetToday'),
            last7: t('dateRange.presetLast7'),
            thisMonth: t('dateRange.presetThisMonth'),
            thisYear: t('dateRange.presetThisYear'),
            custom: t('dateRange.presetCustom'),
          }}
          fromLabel={t('dateRange.from')}
          toLabel={t('dateRange.to')}
          startLabel={t('dateRange.startLabel')}
          endLabel={t('dateRange.endLabel')}
          clearLabel={t('dateRange.clear')}
          orderError={
            draft.from !== '' && draft.to !== '' && draft.from > draft.to ? t('dateRange.orderError') : ''
          }
          value={draft}
          onChange={setDraft}
        />
      </Card>

      {/* Visit axis: the five visit-window figures (server-derived only). */}
      <section className="lms-overview__axis" aria-label={t('reportsScreen.overview.visitAxis')}>
        <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
          {t('reportsScreen.overview.visitAxis')}
        </h2>
        {visitAxis === undefined ? (
          <Skeleton lines={2} />
        ) : (
          <dl className="lms-visits-report__aggregates">
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.overview.visitCount')}</dt>
              <dd className="lms-kpi-card__value">{visitAxis.visitCount}</dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.overview.totalBilled')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalBilled, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.overview.totalPaid')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalPaid, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.overview.totalSettled')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalSettled, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.overview.totalOutstanding')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalOutstanding, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Payment axis: the paidAt-window figure, never under the visit axis. */}
      <section className="lms-overview__axis" aria-label={t('reportsScreen.overview.paymentAxis')}>
        <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
          {t('reportsScreen.overview.paymentAxis')}
        </h2>
        <dl className="lms-visits-report__aggregates">
          <div>
            <dt className="lms-kpi-card__label">{t('reportsScreen.overview.totalCollected')}</dt>
            <dd className="lms-kpi-card__value">
              {data === undefined ? (
                <Skeleton />
              ) : (
                <span>
                  {formatMoney(data.paymentAxis.totalCollected, language)}{' '}
                  <span className="lms-kpi-card__currency">{t('currency.label')}</span>
                </span>
              )}
            </dd>
          </div>
        </dl>
        <p className="lms-report-meta" style={{ margin: 0 }}>
          {t('reportsScreen.overview.paymentAxisNote')}
        </p>
      </section>

      {/* Operations: customer creation + per-analysis aggregates. */}
      <section className="lms-overview__axis" aria-label={t('reportsScreen.overview.operations')}>
        <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
          {t('reportsScreen.overview.operations')}
        </h2>
        {operations === undefined ? (
          <Skeleton lines={3} />
        ) : (
          <>
            <dl className="lms-visits-report__aggregates">
              <div>
                <dt className="lms-kpi-card__label">{t('reportsScreen.overview.newCustomers')}</dt>
                <dd className="lms-kpi-card__value">{operations.newCustomers}</dd>
              </div>
              <div>
                <dt className="lms-kpi-card__label">{t('reportsScreen.overview.distinctAnalyses')}</dt>
                <dd className="lms-kpi-card__value">{operations.analyses.distinctAnalyses}</dd>
              </div>
              <div>
                <dt className="lms-kpi-card__label">{t('reportsScreen.overview.itemsCount')}</dt>
                <dd className="lms-kpi-card__value">{operations.analyses.itemsCount}</dd>
              </div>
              <div>
                <dt className="lms-kpi-card__label">{t('reportsScreen.overview.unpricedItems')}</dt>
                <dd className="lms-kpi-card__value">{operations.analyses.unpricedItems}</dd>
              </div>
              <div>
                <dt className="lms-kpi-card__label">{t('reportsScreen.overview.revenueTotal')}</dt>
                <dd className="lms-kpi-card__value">
                  {formatMoney(operations.analyses.revenueTotal, language)}{' '}
                  <span className="lms-kpi-card__currency">{t('currency.label')}</span>
                </dd>
              </div>
            </dl>
            <AnalysisTable rows={operations.analyses.topAnalyses} />
          </>
        )}
      </section>

      {/* Whole-set note: keeps the window figure from being read as the grand
          outstanding total (the dashboards' whole-set KPI, same definition). */}
      {wholeSet !== undefined ? (
        <p className="lms-report-meta">
          {t('reportsScreen.overview.wholeSetNote', {
            amount: formatMoney(wholeSet.outstandingTotal, language),
          })}
        </p>
      ) : null}

      {exporter.element}
    </div>
  );
}

function AnalysisTable({ rows }: { rows: AnalysisAggregateRow[] }): React.JSX.Element {
  const { t } = useTranslation();
  const language = useLanguage();
  const columns: Array<TableColumn<AnalysisAggregateRow>> = [
    { key: 'name', header: t('reportsScreen.analyses.columns.name') },
    { key: 'count', header: t('reportsScreen.analyses.columns.count'), numeric: true },
    { key: 'pricedCount', header: t('reportsScreen.analyses.columns.pricedCount'), numeric: true },
    {
      key: 'revenue',
      header: t('reportsScreen.analyses.columns.revenue'),
      numeric: true,
      render: (row) => formatMoney(row.revenue, language),
    },
  ];
  return (
    <Table
      columns={columns}
      rows={rows}
      getRowId={(row) => row.name}
      caption={t('reportsScreen.analyses.heading')}
      zebra={true}
      stickyHeader={false}
      emptyTitle={t('reportsScreen.analyses.empty')}
    />
  );
}
