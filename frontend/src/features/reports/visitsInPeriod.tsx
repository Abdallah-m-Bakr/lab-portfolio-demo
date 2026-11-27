import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Card,
  ErrorState,
  PageHeader,
  PaginationFooter,
  PeriodPicker,
  Skeleton,
  Spinner,
  Table,
  TotalStateBadge,
  type DateRangeValue,
  type PaginationLabels,
  type TableColumn,
} from '../../components';
import { listVisits, type VisitListItemRecord } from '../../api/visits';
import { getReportsSummary } from '../../api/reports';
import { describeApiError } from '../../api/errorMapping';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { fetchAllPages } from '../../lib/fetch-all';
import type { ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import { useLanguage } from '../../components/TotalsBand';
import type { Language } from '../../i18n';
import './reports.css';

/**
 * Visits-in-period report (Phase 07 — FR-REPORT-001/002/003 + wave): visit
 * rows on the VISIT-DATE axis (`visitAt`), each carrying its analysis summary
 * and per-visit financial state, next to the labeled aggregates (count /
 * billed / paid / SETTLED / outstanding-for-period) — all read from the
 * server payload (`/reports/summary` visitAxis; FR-REPORT-007), never a
 * client sum. The axis note names `visitAt` explicitly so the band cannot be
 * confused with the payments/collections axis (DR-19). Rows carry the state
 * chip (partial/manual) so an unresolved total stays honest in the table.
 * Empty pair means "no filter" (DR-45); `from > to` is blocked locally.
 * Print: same data, controls hidden (DR-46 / print.css).
 */

const EMPTY_RANGE: DateRangeValue = { from: '', to: '' };

export function VisitsInPeriodView(): React.JSX.Element {
  const { t } = useTranslation();
  const language: Language = useLanguage();

  const [draft, setDraft] = useState<DateRangeValue>(EMPTY_RANGE);
  const [applied, setApplied] = useState<DateRangeValue>(EMPTY_RANGE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const rangeInvalid = draft.from !== '' && draft.to !== '' && draft.from > draft.to;

  useEffect(() => {
    const complete = draft.from !== '' && draft.to !== '' && draft.from <= draft.to;
    const cleared = draft.from === '' && draft.to === '';
    if ((!complete && !cleared) || (draft.from === applied.from && draft.to === applied.to)) {
      return undefined;
    }
    const timer = window.setTimeout(() => setApplied(draft), 300);
    return () => window.clearTimeout(timer);
  }, [draft, applied]);

  useEffect(() => {
    setPage(1);
  }, [applied.from, applied.to, pageSize]);

  const paginationLabels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (current, totalPages) => t('pagination.pageInfo', { page: current, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  const mapped = useMemo(() => {
    if (applied.from === '' || applied.to === '') {
      return undefined;
    }
    return {
      from: toIsoDayStart(applied.from),
      to: toIsoDayEnd(applied.to),
    };
  }, [applied]);

  const visitsQuery = useQuery({
    queryKey: ['reports', 'visits-in-period', mapped?.from ?? 'all', mapped?.to ?? 'all', page, pageSize],
    queryFn: () =>
      listVisits({
        ...(mapped ?? {}),
        page,
        pageSize,
      }),
  });

  const totalQuery = useQuery({
    queryKey: ['reports', 'visits-total', mapped?.from ?? 'all', mapped?.to ?? 'all'],
    queryFn: () => getReportsSummary({ visitFrom: mapped?.from, visitTo: mapped?.to }),
  });

  const rows = visitsQuery.data?.data ?? [];
  const meta = visitsQuery.data?.meta;

  const columns = useMemo<Array<TableColumn<VisitListItemRecord>>>(() => {
    const namesSeparator = language === 'en' ? ', ' : '، ';
    return [
      {
        key: 'visitAt',
        header: t('reportsScreen.visits.columns.visitAt'),
        render: (row) => <Link to={`/visits/${row.id}`}>{formatDateTime(row.visitAt, language)}</Link>,
      },
      {
        key: 'customer',
        header: t('reportsScreen.visits.columns.customer'),
        render: (row) => `${row.customerName} — ${row.customerPhone}`,
      },
      {
        key: 'analyses',
        header: t('reportsScreen.visits.columns.analyses'),
        render: (row) => row.analysisNames.join(namesSeparator),
      },
      {
        key: 'visitTotal',
        header: t('reportsScreen.visits.columns.total'),
        numeric: true,
        render: (row) => (
          <>
            {formatMoney(row.totals.visitTotal, language)}
            <TotalStateBadge totals={row.totals} />
          </>
        ),
      },
      {
        key: 'paid',
        header: t('reportsScreen.visits.columns.paid'),
        numeric: true,
        render: (row) => formatMoney(row.totals.paid, language),
      },
      {
        key: 'settled',
        header: t('reportsScreen.visits.columns.settled'),
        numeric: true,
        render: (row) => formatMoney(row.totals.settled, language),
      },
      {
        key: 'outstanding',
        header: t('reportsScreen.visits.columns.outstanding'),
        numeric: true,
        render: (row) => formatMoney(row.totals.outstanding, language),
      },
    ];
  }, [t, language]);

  // ---- Export (export wave): the whole window's visits + aggregates ------
  // The listing walks ALL server pages of the same window; the five labeled
  // aggregates come from the already-loaded /reports/summary payload (they
  // cover the whole window, never a client column sum). Declared BEFORE the
  // error early-return so hook order stays stable.
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    const { rows: allRows, capped } = await fetchAllPages((page) =>
      listVisits({ ...(mapped ?? {}), page, pageSize: 100 }),
    );
    const axis = totalQuery.data?.data.visitAxis;
    const namesSeparator = language === 'en' ? ', ' : '، ';
    const totalWithState = (row: VisitListItemRecord): string => {
      const money = formatMoney(row.totals.visitTotal, language);
      if (row.totals.totalState === 'partial') {
        return `${money} (${t('totalsBand.partialChip')})`;
      }
      if (row.totals.totalSource === 'manual') {
        return `${money} (${t('totalsBand.manualChip')})`;
      }
      return money;
    };
    const metaLines = [
      buildPeriodMetaLine({ range: applied, language, t }),
      buildRowsLine(allRows.length, t),
    ];
    if (capped) {
      metaLines.push(t('exportDoc.rowCapNote', { count: allRows.length }));
    }
    metaLines.push(buildGeneratedLine(language, t));
    return {
      dir: language === 'ar' ? 'rtl' : 'ltr',
      title: t('reportsScreen.visits.heading'),
      meta: metaLines,
      blocks: [
        {
          kind: 'kv',
          entries: [
            [t('reportsScreen.visits.aggregates.visitCount'), String(axis?.visitCount ?? 0)],
            [
              t('reportsScreen.visits.aggregates.totalBilled'),
              `${formatMoney(axis?.totalBilled ?? '0.00', language)} ${t('currency.label')}`,
            ],
            [
              t('reportsScreen.visits.aggregates.totalPaid'),
              `${formatMoney(axis?.totalPaid ?? '0.00', language)} ${t('currency.label')}`,
            ],
            [
              t('reportsScreen.visits.aggregates.totalSettled'),
              `${formatMoney(axis?.totalSettled ?? '0.00', language)} ${t('currency.label')}`,
            ],
            [
              t('reportsScreen.visits.aggregates.totalOutstanding'),
              `${formatMoney(axis?.totalOutstanding ?? '0.00', language)} ${t('currency.label')}`,
            ],
          ],
        },
        {
          kind: 'table',
          columns: [
            { key: 'visitAt', header: t('reportsScreen.visits.columns.visitAt') },
            { key: 'customer', header: t('reportsScreen.visits.columns.customer') },
            { key: 'analyses', header: t('reportsScreen.visits.columns.analyses') },
            { key: 'visitTotal', header: t('reportsScreen.visits.columns.total'), numeric: true },
            { key: 'paid', header: t('reportsScreen.visits.columns.paid'), numeric: true },
            { key: 'settled', header: t('reportsScreen.visits.columns.settled'), numeric: true },
            { key: 'outstanding', header: t('reportsScreen.visits.columns.outstanding'), numeric: true },
          ],
          rows: allRows.map((row) => [
            formatDateTime(row.visitAt, language),
            `${row.customerName} — ${row.customerPhone}`,
            row.analysisNames.join(namesSeparator),
            totalWithState(row),
            formatMoney(row.totals.paid, language),
            formatMoney(row.totals.settled, language),
            formatMoney(row.totals.outstanding, language),
          ]),
          emptyText: t('reportsScreen.visits.empty'),
        },
      ],
    };
  }, [applied, language, mapped, t, totalQuery.data]);

  const exporter = useExportActions({
    rootId: 'report-visits-export-root',
    filename: 'reports-visits-period',
    build: buildExportPayload,
  });

  if (visitsQuery.isError) {
    return (
      <>
        <PageHeader title={t('reportsScreen.visits.heading')} subtitle={t('reportsScreen.visits.axisHint')} />
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(visitsQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void visitsQuery.refetch()}
        />
      </>
    );
  }

  const visitAxis = totalQuery.data?.data.visitAxis;

  return (
    <div className="lms-report-view">
      <PageHeader
        title={t('reportsScreen.visits.heading')}
        subtitle={t('reportsScreen.visits.axisHint')}
        actions={
          <PrintPdfActions
            busy={exporter.busy}
            onPrint={exporter.print}
            onDownloadPdf={exporter.downloadPdf}
          />
        }
      />

      {/* Applied-range text stays visible in print (the filter card is hidden). */}
      <p className="lms-report-meta lms-print-keep lms-applied-note">
        {mapped === undefined
          ? t('dateRange.appliedAllTime')
          : t('dateRange.appliedRange', { from: applied.from, to: applied.to })}
      </p>

      <Card className="lms-report-filters lms-print-hide">
        <PeriodPicker
          ariaLabel={t('reportsScreen.visits.quickPeriods')}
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
          orderError={rangeInvalid ? t('dateRange.orderError') : ''}
          value={draft}
          onChange={setDraft}
        />
      </Card>

      {/* The five labeled aggregates (visit axis) — server payload only. */}
      <section className="lms-report-total" aria-label={t('reportsScreen.visits.heading')}>
        {visitAxis === undefined ? (
          <Skeleton lines={2} />
        ) : (
          <dl className="lms-visits-report__aggregates">
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.visits.aggregates.visitCount')}</dt>
              <dd className="lms-kpi-card__value">{visitAxis.visitCount}</dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.visits.aggregates.totalBilled')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalBilled, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.visits.aggregates.totalPaid')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalPaid, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.visits.aggregates.totalSettled')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalSettled, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
            <div>
              <dt className="lms-kpi-card__label">{t('reportsScreen.visits.aggregates.totalOutstanding')}</dt>
              <dd className="lms-kpi-card__value">
                {formatMoney(visitAxis.totalOutstanding, language)}{' '}
                <span className="lms-kpi-card__currency">{t('currency.label')}</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {visitsQuery.isFetching ? (
        <div role="status" aria-live="polite" className="lms-report-refresh">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}

      {visitsQuery.isLoading ? (
        <Card elevated={false}>
          <Skeleton variant="table" lines={5} />
        </Card>
      ) : (
        <Table<VisitListItemRecord>
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          caption={t('reportsScreen.visits.heading')}
          emptyTitle={t('reportsScreen.visits.empty')}
          zebra={true}
          stickyHeader={true}
          footer={
            meta !== undefined ? (
              <PaginationFooter
                meta={meta}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                labels={paginationLabels}
              />
            ) : undefined
          }
        />
      )}

      {exporter.element}
    </div>
  );
}
