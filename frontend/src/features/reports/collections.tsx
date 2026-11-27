import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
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
} from '../../components';
import { listPaymentsRange } from '../../api/payments';
import { getReportsSummary } from '../../api/reports';
import { describeApiError } from '../../api/errorMapping';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { fetchAllPages } from '../../lib/fetch-all';
import type { ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import type { Language } from '../../i18n';
import { usePaymentsColumns } from '../payments/payments-columns';
import './reports.css';

/**
 * Collections view (Phase 06 — FR-REPORT-004/FR-REPORT-006): payments are
 * listed by the PAYMENT-DATE axis (`paidAt`); the total comes exclusively
 * from the server payload (`/reports/summary` paymentAxis.totalCollected,
 * FR-REPORT-007) and the heading names the axis explicitly so this aggregate
 * is never shown under a visit-axis label (A-09/A-10). The range fields map
 * to inclusive day bounds computed from the LOCAL calendar (DR-08) — an
 * empty range means "all payments" (server allows bounded/None pairs? No:
 * both bounds are sent together, never one alone).
 */

const EMPTY_RANGE: DateRangeValue = { from: '', to: '' };

export function CollectionsView(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';
  const [draft, setDraft] = useState<DateRangeValue>(EMPTY_RANGE);
  const [applied, setApplied] = useState<DateRangeValue>(EMPTY_RANGE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const rangeInvalid = draft.from !== '' && draft.to !== '' && draft.from > draft.to;

  // Apply the draft range when it becomes valid (both bounds or both empty).
  useEffect(() => {
    const complete = draft.from !== '' && draft.to !== '' && draft.from <= draft.to;
    const cleared = draft.from === '' && draft.to === '';
    if (!complete && !cleared) {
      return undefined;
    }
    if (draft.from === applied.from && draft.to === applied.to) {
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

  const paymentsQuery = useQuery({
    queryKey: ['reports', 'collections', mapped?.from ?? 'all', mapped?.to ?? 'all', page, pageSize],
    queryFn: () => listPaymentsRange({ from: mapped?.from, to: mapped?.to, page, pageSize }),
  });
  const totalQuery = useQuery({
    queryKey: ['reports', 'collections-total', mapped?.from ?? 'all', mapped?.to ?? 'all'],
    queryFn: () => getReportsSummary({ payFrom: mapped?.from, payTo: mapped?.to }),
  });

  // SHARED columns (search-completion wave): the exact same factory renders
  // the global-search payments section — money/date formats cannot drift apart.
  const columns = usePaymentsColumns({ variant: 'collection' });

  const rows = paymentsQuery.data?.data ?? [];
  const meta = paymentsQuery.data?.meta;
  const total = totalQuery.data?.data.paymentAxis.totalCollected;

  // ---- Export (export wave): every payment in the paidAt window ----------
  // The listing is server-paginated on screen; the export walks ALL pages
  // with the same window. The total comes from the already-loaded summary
  // query (range totals are page-independent) — never a client column sum.
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    const { rows: allRows, capped } = await fetchAllPages((page) =>
      listPaymentsRange({ from: mapped?.from, to: mapped?.to, page, pageSize: 100 }),
    );
    const collected = totalQuery.data?.data.paymentAxis.totalCollected;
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
      title: t('reportsScreen.collections.heading'),
      meta: metaLines,
      blocks: [
        {
          kind: 'kv',
          entries: [
            [
              t('reportsScreen.collections.total'),
              `${formatMoney(collected ?? '0.00', language)} ${t('currency.label')}`,
            ],
          ],
        },
        {
          kind: 'table',
          columns: [
            { key: 'customer', header: t('reportsScreen.collections.columns.customer') },
            { key: 'visitId', header: t('reportsScreen.collections.columns.visit') },
            { key: 'methodName', header: t('reportsScreen.collections.columns.method') },
            { key: 'paidAt', header: t('reportsScreen.collections.columns.paidAt') },
            { key: 'amount', header: t('reportsScreen.collections.columns.amount'), numeric: true },
          ],
          rows: allRows.map((row) => [
            row.customerName,
            `#${row.visitId}`,
            `${row.methodName} (${row.methodCode})`,
            formatDateTime(row.paidAt, language),
            formatMoney(row.amount, language),
          ]),
          emptyText: t('reportsScreen.collections.empty'),
        },
      ],
    };
  }, [applied, language, mapped, t, totalQuery.data]);

  const exporter = useExportActions({
    rootId: 'report-collections-export-root',
    filename: 'reports-collections',
    build: buildExportPayload,
  });

  if (paymentsQuery.isError) {
    return (
      <ErrorState
        title={t('errors.loadFailedTitle')}
        description={describeApiError(paymentsQuery.error).message}
        retryLabel={t('errors.retry')}
        onRetry={() => void paymentsQuery.refetch()}
      />
    );
  }

  return (
    <div className="lms-report-view">
      <PageHeader
        title={t('reportsScreen.collections.heading')}
        subtitle={t('reportsScreen.collections.axisHint')}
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
          ariaLabel={t('reportsScreen.collections.quickPeriods')}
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
      <section className="lms-report-total" aria-label={t('reportsScreen.collections.total')}>
        <p className="lms-kpi-card__label">{t('reportsScreen.collections.total')}</p>
        {totalQuery.isLoading ? (
          <Skeleton />
        ) : (
          <p className="lms-kpi-card__value">
            {formatMoney(total ?? '0.00', language)}{' '}
            <span className="lms-kpi-card__currency">{t('currency.label')}</span>
          </p>
        )}
      </section>
      {paymentsQuery.isFetching ? (
        <div role="status" aria-live="polite" className="lms-report-refresh">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}
      {rows.length === 0 && !paymentsQuery.isLoading ? (
        <Card className="lms-report-empty">{t('reportsScreen.collections.empty')}</Card>
      ) : (
        <Table
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          caption={t('reportsScreen.collections.heading')}
          zebra={true}
          emptyTitle={t('reportsScreen.collections.empty')}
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
