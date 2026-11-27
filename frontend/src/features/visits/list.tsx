import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Card,
  ErrorState,
  PageHeader,
  PaginationFooter,
  PeriodPicker,
  Skeleton,
  Table,
  type PaginationLabels,
} from '../../components';
import { listVisits, type VisitListItemRecord } from '../../api/visits';
import { describeApiError } from '../../api/errorMapping';
import { PrintPdfActions } from '../../components/PrintPdfActions';
import { useExportActions } from '../../components/use-export';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { useLanguage } from '../../components/TotalsBand';
import type { Language } from '../../i18n';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { fetchAllPages } from '../../lib/fetch-all';
import type { ExportColumn, ExportPayload } from '../../lib/export-doc';
import { buildGeneratedLine, buildPeriodMetaLine, buildRowsLine } from '../../lib/export-meta';
import { formatNativeDay } from '../../lib/period';
import { useVisitColumns } from './visits-columns';
import './visits.css';

/**
 * Visits list screen (Phase 05 — FR-SEARCH-003/006 shortcut + A-31; wave
 * FR-UX-001/FR-UX-002, reworked per the operator note): - the permanent
 * "from/to date pair" block is GONE — quick periods + «تاريخ مخصص» live in
 * ONE picker; the custom date inputs exist in the DOM only while that chip
 * is active and only a COMPLETE pair goes to the server (both-or-neither
 * stays a server rule, DR-45) with from<=to validated locally; - rows show
 * the state-driven total chip (partial/manual) so an unresolved total is
 * honest at a glance; - server pagination; the LOADING state renders the
 * shared Skeleton (Card+table lines) instead of the table — Loading/Success/
 * Empty/Error stay separate, so an empty-results message never renders while
 * a request is still in flight; rows link to the visit record.
 * Failures render the localized ErrorState.
 */

const PAGE_SIZE = 20;

export function VisitsPage(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const language: Language = useLanguage();

  const [range, setRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [page, setPage] = useState(1);

  const bothSet = range.from !== '' && range.to !== '';
  // DR-45 both-or-neither + local ORDER block: a reversed pair (from > to)
  // goes NOWHERE (the picker shows the localized orderError instead, mirroring
  // the server 422 DATE_RANGE_ORDER rule without a round-trip).
  const validPair = bothSet && range.from <= range.to;

  useEffect(() => {
    setPage(1);
  }, [range.from, range.to, pageSize]);

  const paginationLabels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (page, totalPages) => t('pagination.pageInfo', { page, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  const visitsQuery = useQuery({
    queryKey: ['visits-list', validPair ? range.from : null, validPair ? range.to : null, page, pageSize],
    queryFn: () =>
      listVisits({
        ...(validPair ? { from: toIsoDayStart(range.from), to: toIsoDayEnd(range.to) } : {}),
        page,
        pageSize,
      }),
  });

  const rows = visitsQuery.data?.data ?? [];
  const meta = visitsQuery.data?.meta;

  // ---- Export (export wave) ------------------------------------------------
  // Paper carries EVERY visit matching the current filter (the on-screen
  // table is one server page of it), titled by the exact window: preset
  // wording + real dates, the explicit pair, or an honest all-dates title.
  // Column order/headers/formatters mirror the on-screen table (the screen's
  // action-only «فتح» link column carries no data and is dropped on paper).
  const buildExportPayload = useCallback(async (): Promise<ExportPayload> => {
    const filter = validPair ? { from: toIsoDayStart(range.from), to: toIsoDayEnd(range.to) } : {};
    const { rows: allRows, capped } = await fetchAllPages((page) =>
      listVisits({ ...filter, page, pageSize: 100 }),
    );

    const exportColumns: ExportColumn[] = [
      { key: 'visitAt', header: t('visitsScreen.table.visitAt') },
      { key: 'customerName', header: t('visitsScreen.table.customer') },
      { key: 'patientAge', header: t('visitsScreen.table.age'), numeric: true },
      { key: 'doctorName', header: t('visitsScreen.table.doctor') },
      { key: 'lineItems', header: t('visitsScreen.table.items') },
      { key: 'visitTotal', header: t('visitsScreen.table.total'), numeric: true },
      { key: 'paid', header: t('visitsScreen.table.paid'), numeric: true },
      { key: 'outstanding', header: t('visitsScreen.table.outstanding'), numeric: true },
    ];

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

    const cells = allRows.map((row) => {
      const items =
        row.lineItems.length === 0
          ? '—'
          : `${
              row.lineItems.length > 1 ? ` (${row.lineItems.length})` : ''
            } ${row.lineItems.map((item) => item.name).join('، ')}`.trimStart();
      return [
        formatDateTime(row.visitAt, language),
        row.customerName,
        row.patientAge === null ? '—' : String(row.patientAge),
        row.doctorName ?? '—',
        items,
        totalWithState(row),
        formatMoney(row.totals.paid, language),
        formatMoney(row.totals.outstanding, language),
      ];
    });

    const title = validPair
      ? t('exportDoc.visitsTitleRange', {
          from: formatNativeDay(range.from, language),
          to: formatNativeDay(range.to, language),
        })
      : t('exportDoc.visitsTitleAll');
    const metaLines = [buildPeriodMetaLine({ range, language, t }), buildRowsLine(allRows.length, t)];
    if (capped) {
      metaLines.push(t('exportDoc.rowCapNote', { count: allRows.length }));
    }
    metaLines.push(buildGeneratedLine(language, t));

    return {
      dir: language === 'ar' ? 'rtl' : 'ltr',
      title,
      meta: metaLines,
      blocks: [
        {
          kind: 'table',
          columns: exportColumns,
          rows: cells,
          emptyText: t('exportDoc.empty'),
        },
      ],
    };
  }, [language, range, t, validPair]);

  const exporter = useExportActions({
    rootId: 'visits-export-root',
    filename: 'visits-report',
    build: buildExportPayload,
  });

  // SHARED columns (search-completion wave): the exact same factory renders
  // the global-search visits section — total chips/formats cannot drift apart.
  const columns = useVisitColumns();

  return (
    <>
      <PageHeader
        title={t('page.visits.title')}
        subtitle={t('page.visits.subtitle')}
        actions={
          <>
            <PrintPdfActions
              busy={exporter.busy}
              onPrint={exporter.print}
              onDownloadPdf={exporter.downloadPdf}
            />
            <Button variant="primary" size="md" onClick={() => navigate('/visits/new')}>
              {t('visitsScreen.actions.newVisit')}
            </Button>
          </>
        }
      />

      <div className="lms-visits-toolbar">
        <PeriodPicker
          ariaLabel={t('visitsScreen.filter.quickPeriods')}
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
          orderError={bothSet && range.from > range.to ? t('dateRange.orderError') : ''}
          value={range}
          onChange={(next) => setRange(next)}
        />
      </div>

      {visitsQuery.isError ? (
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(visitsQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void visitsQuery.refetch()}
        />
      ) : visitsQuery.isPending ? (
        // Loading (first fetch of THIS list key): the shimmering table
        // skeleton stands in for the rows — the empty table (and its «لا
        // يوجد بيانات لعرضها») is a SUCCESS statement and stays hidden
        // until the data has actually landed.
        <Card elevated={false}>
          <Skeleton variant="table" lines={6} />
        </Card>
      ) : (
        <Table<VisitListItemRecord>
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          caption={t('page.visits.title')}
          emptyTitle={t('table.empty')}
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
    </>
  );
}
