import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Card,
  ErrorState,
  PageHeader,
  PaginationFooter,
  PeriodPicker,
  Skeleton,
  Spinner,
  Table,
  type DateRangeValue,
  type PaginationLabels,
  type TableColumn,
} from '../../components';
import { getOutstandingReport, type OutstandingVisitRow } from '../../api/reports';
import { describeApiError } from '../../api/errorMapping';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { fetchAllPages } from '../../lib/fetch-all';
import type { ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import type { Language } from '../../i18n';
import './reports.css';

/**
 * Outstanding view (Phase 06 — FR-REPORT-005/FR-REPORT-006): visits with
 * outstanding > 0 listed on the VISIT-DATE axis (optional filter; the empty
 * window lists all visits), with per-visit contact info and the clearly
 * labeled "Total outstanding" aggregate — never under a "collected" heading
 * (A-11). The aggregate covers ALL matching visits (server totals), while the
 * listing is the current page; the includeFullyPaid toggle exists server-side
 * and is surfaced truthfully here.
 */

const EMPTY_RANGE: DateRangeValue = { from: '', to: '' };

export function OutstandingView(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';
  const [draft, setDraft] = useState<DateRangeValue>(EMPTY_RANGE);
  const [applied, setApplied] = useState<DateRangeValue>(EMPTY_RANGE);
  const [includeFullyPaid, setIncludeFullyPaid] = useState(false);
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
  }, [applied.from, applied.to, includeFullyPaid, pageSize]);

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

  const outstandingQuery = useQuery({
    queryKey: [
      'reports',
      'outstanding',
      mapped?.from ?? 'all',
      mapped?.to ?? 'all',
      includeFullyPaid ? 'paid' : 'open',
      page,
      pageSize,
    ],
    queryFn: () =>
      getOutstandingReport({
        from: mapped?.from,
        to: mapped?.to,
        includeFullyPaid,
        page,
        pageSize,
      }),
  });

  const columns = useMemo<Array<TableColumn<OutstandingVisitRow>>>(
    () => [
      {
        key: 'customer',
        header: t('reportsScreen.outstanding.columns.customer'),
        render: (row) => `${row.customerName} — ${row.customerPhone}`,
      },
      {
        key: 'visitId',
        header: t('reportsScreen.outstanding.columns.visit'),
        render: (row) => <Link to={`/visits/${row.visitId}`}>{`#${row.visitId}`}</Link>,
      },
      {
        key: 'visitAt',
        header: t('reportsScreen.outstanding.columns.visitAt'),
        render: (row) => formatDateTime(row.visitAt, language),
      },
      {
        key: 'visitTotal',
        header: t('reportsScreen.outstanding.columns.total'),
        numeric: true,
        render: (row) => formatMoney(row.visitTotal, language),
      },
      {
        key: 'paid',
        header: t('reportsScreen.outstanding.columns.paid'),
        numeric: true,
        render: (row) => formatMoney(row.paid, language),
      },
      {
        key: 'settled',
        header: t('reportsScreen.outstanding.columns.settled'),
        numeric: true,
        render: (row) => formatMoney(row.settled, language),
      },
      {
        key: 'outstanding',
        header: t('reportsScreen.outstanding.columns.outstanding'),
        numeric: true,
        render: (row) => formatMoney(row.outstanding, language),
      },
    ],
    [t, language],
  );

  const rows = outstandingQuery.data?.data ?? [];
  const meta = outstandingQuery.data?.meta;
  const totals = outstandingQuery.data?.totals;

  // ---- Export (export wave): every matching visit with its balance -------
  // Walks ALL pages of the outstanding listing with the same window and
  // includeFullyPaid state; the aggregate block reuses the SERVER totals
  // (they already cover every matching visit, not only one page).
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    let serverTotals: { matchingVisits: number; outstandingAggregate: string } | undefined;
    const captureTotals = (
      envelope: Awaited<ReturnType<typeof getOutstandingReport>>,
    ): Awaited<ReturnType<typeof getOutstandingReport>> => {
      serverTotals = envelope.totals;
      return envelope;
    };
    const { rows: allRows, capped } = await fetchAllPages(async (page) =>
      captureTotals(
        await getOutstandingReport({
          from: mapped?.from,
          to: mapped?.to,
          includeFullyPaid,
          page,
          pageSize: 100,
        }),
      ),
    );
    const metaLines = [buildPeriodMetaLine({ range: applied, language, t })];
    if (includeFullyPaid) {
      metaLines.push(t('reportsScreen.outstanding.includeFullyPaid'));
    }
    metaLines.push(buildRowsLine(allRows.length, t));
    if (capped) {
      metaLines.push(t('exportDoc.rowCapNote', { count: allRows.length }));
    }
    metaLines.push(buildGeneratedLine(language, t));
    return {
      dir: language === 'ar' ? 'rtl' : 'ltr',
      title: t('reportsScreen.outstanding.heading'),
      meta: metaLines,
      blocks: [
        {
          kind: 'kv',
          entries: [
            [
              t('reportsScreen.outstanding.total'),
              `${formatMoney(serverTotals?.outstandingAggregate ?? '0.00', language)} ${t('currency.label')}`,
            ],
          ],
          note: t('reportsScreen.outstanding.matching', { count: serverTotals?.matchingVisits ?? 0 }),
        },
        {
          kind: 'table',
          columns: [
            { key: 'customer', header: t('reportsScreen.outstanding.columns.customer') },
            { key: 'visitId', header: t('reportsScreen.outstanding.columns.visit') },
            { key: 'visitAt', header: t('reportsScreen.outstanding.columns.visitAt') },
            { key: 'visitTotal', header: t('reportsScreen.outstanding.columns.total'), numeric: true },
            { key: 'paid', header: t('reportsScreen.outstanding.columns.paid'), numeric: true },
            { key: 'settled', header: t('reportsScreen.outstanding.columns.settled'), numeric: true },
            { key: 'outstanding', header: t('reportsScreen.outstanding.columns.outstanding'), numeric: true },
          ],
          rows: allRows.map((row) => [
            `${row.customerName} — ${row.customerPhone}`,
            `#${row.visitId}`,
            formatDateTime(row.visitAt, language),
            formatMoney(row.visitTotal, language),
            formatMoney(row.paid, language),
            formatMoney(row.settled, language),
            formatMoney(row.outstanding, language),
          ]),
          emptyText: t('reportsScreen.outstanding.empty'),
        },
      ],
    };
  }, [applied, includeFullyPaid, language, mapped, t]);

  const exporter = useExportActions({
    rootId: 'report-outstanding-export-root',
    filename: 'reports-outstanding',
    build: buildExportPayload,
  });

  if (outstandingQuery.isError) {
    return (
      <ErrorState
        title={t('errors.loadFailedTitle')}
        description={describeApiError(outstandingQuery.error).message}
        retryLabel={t('errors.retry')}
        onRetry={() => void outstandingQuery.refetch()}
      />
    );
  }

  return (
    <div className="lms-report-view">
      <PageHeader
        title={t('reportsScreen.outstanding.heading')}
        subtitle={t('reportsScreen.outstanding.axisHint')}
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
          ariaLabel={t('reportsScreen.outstanding.quickPeriods')}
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
        <label className="lms-outstanding__toggle">
          <input
            type="checkbox"
            checked={includeFullyPaid}
            onChange={(event) => setIncludeFullyPaid(event.target.checked)}
          />
          {t('reportsScreen.outstanding.includeFullyPaid')}
        </label>
      </Card>
      <section className="lms-report-total" aria-label={t('reportsScreen.outstanding.total')}>
        <p className="lms-kpi-card__label">{t('reportsScreen.outstanding.total')}</p>
        {outstandingQuery.isLoading ? (
          <Skeleton />
        ) : (
          <p className="lms-kpi-card__value">
            {formatMoney(totals?.outstandingAggregate ?? '0.00', language)}{' '}
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        )}
        {totals !== undefined ? (
          <p className="lms-report-meta">
            {t('reportsScreen.outstanding.matching', { count: totals.matchingVisits })}
          </p>
        ) : null}
      </section>
      {outstandingQuery.isFetching ? (
        <div role="status" aria-live="polite" className="lms-report-refresh">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}
      {rows.length === 0 && !outstandingQuery.isLoading ? (
        <Card className="lms-report-empty">{t('reportsScreen.outstanding.empty')}</Card>
      ) : (
        <Table
          columns={columns}
          rows={rows}
          getRowId={(row) => row.visitId}
          caption={t('reportsScreen.outstanding.heading')}
          zebra={true}
          emptyTitle={t('reportsScreen.outstanding.empty')}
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
