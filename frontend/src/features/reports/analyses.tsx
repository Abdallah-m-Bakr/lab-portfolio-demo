import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Card,
  ErrorState,
  PageHeader,
  PeriodPicker,
  Skeleton,
  Spinner,
  Table,
  type DateRangeValue,
  type TableColumn,
} from '../../components';
import { getAnalysesReport, type AnalysisAggregateRow } from '../../api/reports';
import { describeApiError } from '../../api/errorMapping';
import { formatMoney } from '../../i18n/formatters';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { useLanguage } from '../../components/TotalsBand';
import type { Language } from '../../i18n';
import type { ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import './reports.css';

/**
 * Per-analysis aggregates report (wave FR-UX-007): visits in the visitAt ⏱
 * window are decomposed BY ANALYSIS NAME — one row per distinct analysis with
 * its matched count, PRICED count and the exact priced-only revenue (a broken
 * star: unpriced rows are counted in `unpricedItems` but are NEVER zero-
 * substituted into the revenue per DR-53). Totals render from the SAME
 * request's payload — no column of the client's invention.
 */

const EMPTY_RANGE: DateRangeValue = { from: '', to: '' };

export function AnalysesReportView(): React.JSX.Element {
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

  const analysesQuery = useQuery({
    queryKey: ['reports', 'analyses', mapped?.from ?? 'all', mapped?.to ?? 'all'],
    queryFn: () => getAnalysesReport({ from: mapped?.from, to: mapped?.to }),
  });

  // ---- Export (export wave): snapshot of the LOADED aggregates -----------
  // One unpaginated request already holds every row; the payload reuses the
  // cached query data. Declared BEFORE the error early-return so hook order
  // stays stable.
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    // Reuse the loaded snapshot when present; a click during the initial
    // load fetches the SAME one-shot request instead of failing.
    const snapshot =
      analysesQuery.data?.data ?? (await getAnalysesReport({ from: mapped?.from, to: mapped?.to })).data;
    const metaLines = [
      buildPeriodMetaLine({ range: applied, language, t }),
      buildRowsLine(snapshot.rows.length, t),
      buildGeneratedLine(language, t),
    ];
    return {
      dir: language === 'ar' ? 'rtl' : 'ltr',
      title: t('reportsScreen.analyses.heading'),
      meta: metaLines,
      blocks: [
        {
          kind: 'kv',
          entries: [
            [t('reportsScreen.analyses.totals.distinctAnalyses'), String(snapshot.totals.distinctAnalyses)],
            [t('reportsScreen.analyses.totals.itemsCount'), String(snapshot.totals.itemsCount)],
            [t('reportsScreen.analyses.totals.unpricedItems'), String(snapshot.totals.unpricedItems)],
            [
              t('reportsScreen.analyses.totals.revenueTotal'),
              `${formatMoney(snapshot.totals.revenueTotal, language)} ${t('currency.label')}`,
            ],
          ],
        },
        {
          kind: 'table',
          columns: [
            { key: 'name', header: t('reportsScreen.analyses.columns.name') },
            { key: 'count', header: t('reportsScreen.analyses.columns.count'), numeric: true },
            { key: 'pricedCount', header: t('reportsScreen.analyses.columns.pricedCount'), numeric: true },
            { key: 'revenue', header: t('reportsScreen.analyses.columns.revenue'), numeric: true },
          ],
          rows: snapshot.rows.map((row) => [
            row.name,
            String(row.count),
            String(row.pricedCount),
            formatMoney(row.revenue, language),
          ]),
          emptyText: t('reportsScreen.analyses.empty'),
        },
      ],
    };
  }, [analysesQuery.data, applied, mapped?.from, mapped?.to, language, t]);

  const exporter = useExportActions({
    rootId: 'report-analyses-export-root',
    filename: 'reports-analyses',
    build: buildExportPayload,
  });

  if (analysesQuery.isError) {
    return (
      <div className="lms-report-view">
        <PageHeader
          title={t('reportsScreen.analyses.heading')}
          subtitle={t('reportsScreen.analyses.axisHint')}
        />
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(analysesQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void analysesQuery.refetch()}
        />
      </div>
    );
  }

  const rows = analysesQuery.data?.data.rows ?? [];
  const totals = analysesQuery.data?.data.totals;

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
    <div className="lms-report-view">
      <PageHeader
        title={t('reportsScreen.analyses.heading')}
        subtitle={t('reportsScreen.analyses.axisHint')}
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
          ariaLabel={t('reportsScreen.analyses.quickPeriods')}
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

      {/* The four server totals — unpriced stays visible next to revenue (DR-53). */}
      <section className="lms-report-total" aria-label={t('reportsScreen.analyses.heading')}>
        {totals === undefined ? (
          <Skeleton lines={2} />
        ) : (
          <dl className="lms-visits-report__aggregates">
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.analyses.totals.distinctAnalyses')}</dt>
              <dd className="lms-kpi-card__value">{totals.distinctAnalyses}</dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.analyses.totals.itemsCount')}</dt>
              <dd className="lms-kpi-card__value">{totals.itemsCount}</dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.analyses.totals.unpricedItems')}</dt>
              <dd className="lms-kpi-card__value">{totals.unpricedItems}</dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.analyses.totals.revenueTotal')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(totals.revenueTotal, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {analysesQuery.isFetching ? (
        <div role="status" aria-live="polite" className="lms-report-refresh">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}

      {analysesQuery.isLoading ? (
        <Card elevated={false}>
          <Skeleton variant="table" lines={5} />
        </Card>
      ) : (
        <Table
          columns={columns}
          rows={rows}
          getRowId={(row) => row.name}
          caption={t('reportsScreen.analyses.heading')}
          emptyTitle={t('reportsScreen.analyses.empty')}
          zebra={true}
          stickyHeader={false}
        />
      )}

      {exporter.element}
    </div>
  );
}
