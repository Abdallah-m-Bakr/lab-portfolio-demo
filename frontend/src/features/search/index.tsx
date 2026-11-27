import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Card,
  ErrorState,
  PageHeader,
  PaginationFooter,
  PeriodPicker,
  SearchField,
  Skeleton,
  Spinner,
  Table,
  type PaginationLabels,
  type TableColumn,
} from '../../components';
import { searchAnalyses, type AnalysisSearchRow } from '../../api/analyses';
import { listVisits, type VisitListItemRecord } from '../../api/visits';
import { describeApiError } from '../../api/errorMapping';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import type { Language } from '../../i18n';
import { toIsoDayEnd, toIsoDayStart } from '../../lib/date';
import { resolveSearchMode } from '../../lib/analysis-terms';
import { useDebouncedValue } from '../../lib/hooks';
import { useVisitColumns } from '../visits/visits-columns';
import { GlobalSearchSections } from './global-results';
import './search.css';

/**
 * Analysis-search screen (Phase 07 — FR-SEARCH-002/005/006, A-01..A-03;
 * merged per the operator note): ONE search field is THE search: it keeps the
 * original analyses search (name contains, server-side, prices + per-visit
 * money) AND probes `/api/v1/search` with the same text to surface the other
 * record categories (customers with phones, visits, payments) below — there
 * is NO standalone «البحث الشامل» page or duplicate field anymore; the
 * standalone page/route/nav entry were removed.
 *
 * The ANALYSIS TEXT is what makes a search ACTIVE (2026-10-28 gate): a date
 * picked alone NEVER activates the screen — no results table and no
 * /analyses request — it only shows the localized «أدخل كلمة البحث أولًا»
 * hint. A typed analysis (one name, or SEVERAL separated by « - » which the
 * server resolves as "the visit holds ALL of them") plus an optional date
 * window go to the server TOGETHER;
 * - the visit-date pair keeps the SRS both-or-neither rule (DR-45): quick
 *   periods + «تاريخ مخصص» live in ONE picker and the custom inputs EXIST in
 *   the DOM only while that chip is active (the old permanent from/to block
 *   is gone); a from>to pair is blocked locally with the localized error;
 * - `totals` (count + price total) come verbatim from the server payload over
 *   the WHOLE matched set — the UI never sums rows (A-03);
 * - print prints exactly what the screen shows (DR-46).
 *
 * Multi-analysis presentation (the visits-table wave): the parsed term shape
 * decides the PRESENTING table, mirroring the server's STRICT parse exactly
 * (`lib/analysis-terms.ts`). ONE term keeps the dedicated analyses (line
 * item) table exactly as before; N>1 « - »-separated terms (a dash surrounded
 * by whitespace) replace it with the EXISTING visits table (`useVisitColumns`,
 * the same component, columns, formats and behaviors the visits page
 * renders) driven by `GET /visits?analysisName=…`: every row is ONE visit
 * holding ALL the requested analyses, never a per-analysis row and never a
 * visit with only some of them. A TIGHT dash never flips the mode — real
 * names legitimately carry unspaced dashes («م-06-قياس») — and keeps its
 * documented zero-hit loose retry in the line-item presentation. Both modes
 * send the SAME active text + period pair to the server TOGETHER, so the
 * results always satisfy every condition at once.
 */

const EMPTY_RANGE = { from: '', to: '' } as const;
/** Number of skeleton rows shown while the first fetch is in flight. */
const SKELETON_ROWS = 6;

export function AnalysesSearchPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';

  const [searchText, setSearchText] = useState('');
  const [draft, setDraft] = useState<{ from: string; to: string }>(EMPTY_RANGE);
  const [applied, setApplied] = useState<{ from: string; to: string }>(EMPTY_RANGE);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const debouncedQuery = useDebouncedValue(searchText, 300);

  const rangeInvalid = draft.from !== '' && draft.to !== '' && draft.from > draft.to;

  // Apply the draft when the pair is complete (both bounds) or fully cleared;
  // a half-filled pair never reaches the server (DR-45 both-or-neither UX).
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
  }, [debouncedQuery, applied.from, applied.to, pageSize]);

  const paginationLabels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (current, totalPages) => t('pagination.pageInfo', { page: current, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  const appliedRange = useMemo(() => {
    if (applied.from === '' && applied.to === '') {
      return undefined;
    }
    if (applied.from === '' || applied.to === '') {
      return undefined; // never fabricates a window from a half pair
    }
    return {
      from: toIsoDayStart(applied.from),
      to: toIsoDayEnd(applied.to),
    };
  }, [applied]);

  const nameFilter = debouncedQuery.trim().length >= 2 ? debouncedQuery.trim() : undefined;

  // A search is ACTIVE ONLY for an analysis text ≥ 2 chars (the 2-char
  // minimum matches the server contract; the UI never probes with a
  // sub-minimum text). A date picked alone NEVER opens the screen: no results
  // table, no request — it only makes the localized rangeNeedsQuery hint say
  // what is still missing. With text, an optional COMPLETE period pair
  // narrows the same request server-side (DR-45 both-or-neither).
  const isSearchActive = nameFilter !== undefined;

  // Table-choice decision (parsed EXACTLY like the server): several terms →
  // the existing visits table over GET /visits; one term → the analyses
  // line-item table over GET /analyses, byte-identical to the prior behavior.
  const searchMode = useMemo(() => resolveSearchMode(nameFilter), [nameFilter]);
  const isMultiMode = isSearchActive && searchMode.multi;

  const analysesQuery = useQuery({
    queryKey: [
      'analyses-search',
      nameFilter ?? 'all',
      appliedRange?.from ?? 'all',
      appliedRange?.to ?? 'all',
      page,
      pageSize,
    ],
    queryFn: () =>
      searchAnalyses({
        ...(nameFilter !== undefined ? { name: nameFilter } : {}),
        ...(appliedRange !== undefined ? { from: appliedRange.from, to: appliedRange.to } : {}),
        page,
        pageSize,
      }),
    enabled: isSearchActive && !isMultiMode,
  });

  // Multi-analysis mode: the EXISTING visits endpoint + visits table — the
  // same raw text (the server parses it with the same rules) and the same
  // period pair; every row is one visit holding ALL the requested analyses.
  const visitsQuery = useQuery({
    queryKey: [
      'visits-search',
      nameFilter ?? 'all',
      appliedRange?.from ?? 'all',
      appliedRange?.to ?? 'all',
      page,
      pageSize,
    ],
    queryFn: () =>
      listVisits({
        ...(nameFilter !== undefined ? { analysisName: nameFilter } : {}),
        ...(appliedRange !== undefined ? { from: appliedRange.from, to: appliedRange.to } : {}),
        page,
        pageSize,
      }),
    enabled: isMultiMode,
  });

  const rows = isMultiMode ? (visitsQuery.data?.data ?? []) : (analysesQuery.data?.data ?? []);
  const meta = isMultiMode ? visitsQuery.data?.meta : analysesQuery.data?.meta;
  const activeQuery = isMultiMode ? visitsQuery : analysesQuery;

  // The EXACT visits-table columns the visits page renders (one shared
  // factory — visit-date links, totals chips, outstanding emphasis, the
  // «فتح» action column): the multi-analysis results ARE the visits table,
  // never a bespoke grid.
  const visitColumns = useVisitColumns();

  const columns = useMemo<Array<TableColumn<AnalysisSearchRow>>>(() => {
    return [
      { key: 'name', header: t('searchScreen.columns.name') },
      {
        key: 'price',
        header: t('searchScreen.columns.price'),
        numeric: true,
        render: (row) => (row.price === null ? t('searchScreen.unpriced') : formatMoney(row.price, language)),
      },
      {
        key: 'visitAt',
        header: t('searchScreen.columns.visitAt'),
        render: (row) => (
          <Link to={`/visits/${row.visit.id}`}>{formatDateTime(row.visit.visitAt, language)}</Link>
        ),
      },
      {
        key: 'customer',
        header: t('searchScreen.columns.customer'),
        render: (row) => `${row.visit.customer.name} — ${row.visit.customer.phone}`,
      },
      {
        key: 'paid',
        header: t('searchScreen.columns.paid'),
        numeric: true,
        render: (row) => formatMoney(row.visit.totals.paid, language),
      },
      {
        key: 'outstanding',
        header: t('searchScreen.columns.outstanding'),
        numeric: true,
        render: (row) => formatMoney(row.visit.totals.outstanding, language),
      },
    ];
  }, [t, language]);

  const searchRowId = (row: AnalysisSearchRow | VisitListItemRecord): string => row.id;

  if (activeQuery.isError) {
    return (
      <>
        <PageHeader title={t('page.searchAnalyses.title')} subtitle={t('page.searchAnalyses.subtitle')} />
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(activeQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void activeQuery.refetch()}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('page.searchAnalyses.title')} subtitle={t('page.searchAnalyses.subtitle')} />

      {/* Applied-range note: shown ONLY while a search is active — it names
          the exact window (and search text) in printouts where the filter
          card is hidden, so paper never loses the criteria that produced the
          table. A pre-search screen prints nothing (nothing was filtered). */}
      {isSearchActive ? (
        <p className="lms-report-meta lms-print-keep lms-applied-note">
          {appliedRange === undefined
            ? t('dateRange.appliedAllTime')
            : t('dateRange.appliedRange', { from: applied.from, to: applied.to })}
          {nameFilter !== undefined ? ` · ${t('searchScreen.searchNotePrefix')}: ${nameFilter}` : ''}
        </p>
      ) : null}

      <Card className="lms-search-toolbar lms-print-hide">
        <div>
          <SearchField
            label={t('searchScreen.searchLabel')}
            placeholder={t('searchScreen.searchPlaceholder')}
            value={searchText}
            onValueChange={setSearchText}
            onClear={() => setSearchText('')}
            clearLabel={t('search.clear')}
          />
          {/* Several analyses in ONE search (the server's « - » separator):
              always-on guidance right by the field — RTL/LTR-safe example,
              and the same convention the endpoint resolves server-side. */}
          <p className="lms-report-meta" style={{ margin: 'var(--space-2) 0 0' }}>
            {t('searchScreen.multiHint')}
          </p>
        </div>
        <PeriodPicker
          ariaLabel={t('searchScreen.quickPeriods')}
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
        {appliedRange !== undefined && nameFilter === undefined && !rangeInvalid ? (
          // A date range was picked — but the analysis text that ACTIVATES a
          // search is missing: say exactly that instead of a results table.
          <p className="lms-report-meta" role="status" style={{ margin: 0 }}>
            {t('searchScreen.rangeNeedsQuery')}
          </p>
        ) : nameFilter === undefined && appliedRange === undefined && !rangeInvalid ? (
          <p className="lms-report-meta" style={{ margin: 0 }}>
            {t('globalSearch.idleHint')}
          </p>
        ) : null}
      </Card>

      {isSearchActive ? (
        // ACTIVE search: the presenting table (plus the skeletons/spinner
        // while loading). Before any search the screen renders NO table and
        // no loading state — the toolbar hint is the guidance.
        // - ONE term: the dedicated analyses table, unchanged.
        // - SEVERAL terms: the EXISTING visits table (useVisitColumns) over
        //   GET /visits — one row per visit holding ALL the requested
        //   analyses, with the same pagination/zebra/sticky behaviors.
        <>
          {activeQuery.isFetching ? (
            <div role="status" aria-live="polite" className="lms-report-refresh">
              <Spinner label={t('button.loading')} size="sm" />
            </div>
          ) : null}

          {activeQuery.isLoading ? (
            <Card elevated={false}>
              <Skeleton variant="table" lines={SKELETON_ROWS} />
            </Card>
          ) : isMultiMode ? (
            <Table<VisitListItemRecord>
              columns={visitColumns}
              rows={rows as VisitListItemRecord[]}
              getRowId={searchRowId}
              caption={t('searchScreen.visitsCaption')}
              emptyTitle={t('searchScreen.visitsEmpty')}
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
          ) : (
            <Table<AnalysisSearchRow>
              columns={columns}
              rows={rows as AnalysisSearchRow[]}
              getRowId={searchRowId}
              caption={t('page.searchAnalyses.title')}
              emptyTitle={t('searchScreen.empty')}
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
        </>
      ) : null}

      {/* The same search text, the other record categories (server-side,
          bounded). The applied period is threaded through: visits/analyses/
          payments sections are date-scoped server-side, and the customers
          section (no date dimension) is omitted on dated screens. */}
      <GlobalSearchSections q={nameFilter ?? ''} range={appliedRange} />
    </>
  );
}
