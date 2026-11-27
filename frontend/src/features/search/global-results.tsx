import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  ErrorState,
  PaginationFooter,
  Skeleton,
  Spinner,
  Table,
  type PaginationLabels,
  type TableColumn,
} from '../../components';
import {
  getGlobalSearchCategory,
  type GlobalSearchEnvelope,
  type SearchCategoryKey,
} from '../../api/searchGlobal';
import type { CustomerRecord, PageMeta } from '../../api/customers';
import type { VisitListItemRecord } from '../../api/visits';
import type { PaymentWithVisitContextRecord } from '../../api/payments';
import { describeApiError } from '../../api/errorMapping';
import { useCustomersColumns } from '../customers/customers-columns';
import { useVisitColumns } from '../visits/visits-columns';
import { usePaymentsColumns } from '../payments/payments-columns';
import './global.css';

/**
 * Global-search RESULTS sections (moved in from the removed standalone
 * «البحث الشامل» page; completed in the search-completion wave): ONE free-
 * text probe request goes to EVERY record domain SEPARATELY through the paged
 * `/api/v1/search?q=…&category=…` endpoint — server-side only: the client
 * never loads a whole table to filter locally. Every section:
 * - renders its rows with the SHARED domain columns factory — the exact same
 *   /customers, /visits and /payments tables (one source of truth; the rows
 *   are the domain records verbatim, never a local re-shape);
 * - paginates INDEPENDENTLY (its own page/pageSize; the pager resets to page 1
 *   on a new search / page-size change and clamps a page that fell out of
 *   range after rows shrank);
 * - carries the exact server total in the «shown/total» chip — no fabricated
 *   counts and no client-side money sums;
 * - fails ALONE: an error in one domain keeps the other sections rendered.
 * The «analyses» category is intentionally NOT rendered here: the host page
 * (بحث التحاليل) already produces the FULL analyses results with
 * prices/totals/pagination from the dedicated endpoint in the SAME field —
 * repeating the cheaper hit-list would duplicate them.
 */

type SectionKey = 'customers' | 'visits' | 'payments';

type SectionRows = CustomerRecord[] | VisitListItemRecord[] | PaymentWithVisitContextRecord[];

interface SectionState {
  key: SectionKey;
  page: number;
  pageSize: number;
  setPage: (next: number) => void;
  setPageSize: (next: number) => void;
  query: UseQueryResult<GlobalSearchEnvelope>;
  /** Exact total once this section's probe of the CURRENT page has landed. */
  total?: number;
  /** The current page's rows, typed in the owning section's record shape. */
  rows?: SectionRows;
}

/** One section's honest pager meta (the endpoint echoes only the exact total). */
function sectionMeta(state: { page: number; pageSize: number; total?: number }): PageMeta {
  const total = state.total ?? 0;
  return {
    page: state.page,
    pageSize: state.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / state.pageSize)),
  };
}

/** The paged probe returns exactly one category — same key as requested. */
function pickCategory(
  envelope: GlobalSearchEnvelope | undefined,
  key: SectionKey,
): { total: number; rows: SectionRows } | undefined {
  if (envelope === undefined) {
    return undefined;
  }
  const category = envelope.data.at(0);
  if (category === undefined || category.key !== key) {
    return undefined;
  }
  return { total: category.total, rows: category.rows as SectionRows };
}

function useSectionState(
  applied: string,
  key: SectionKey,
  /** Optional ISO-instant window threaded to the server probe (dated screen). */
  range?: { from: string; to: string },
  /** False never fires the probe (a section removed from dated screens). */
  enabled = true,
): SectionState {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // A NEW search or a page-size change resets THIS section to its first page —
  // sections stay independent (no cross-section carry-over, no extra requests).
  // A range change is part of the search identity (in the query key) and
  // resets the page with it.
  useEffect(() => {
    setPage(1);
  }, [applied, pageSize, range?.from, range?.to]);

  const query = useQuery({
    queryKey: ['global-search', key, applied, page, pageSize, range?.from ?? 'all', range?.to ?? 'all'],
    queryFn: () => getGlobalSearchCategory(applied, key, page, pageSize, range),
    enabled: enabled && applied !== '',
    placeholderData: keepPreviousData,
  });

  const category = pickCategory(query.data, key);

  // A page that fell out of range (rows shrank in flight) clamps to the last
  // live page — bounded-server honesty without fabricating an empty puissance.
  useEffect(() => {
    if (category === undefined) {
      return undefined;
    }
    const totalPages = Math.max(1, Math.ceil(category.total / pageSize));
    if (page > totalPages) {
      setPage(totalPages);
    }
    return undefined;
  }, [category, page, pageSize]);

  return {
    key,
    page,
    pageSize,
    setPage,
    setPageSize,
    query,
    total: category?.total,
    rows: category?.rows,
  };
}

function sectionHeading(key: SearchCategoryKey, t: ReturnType<typeof useTranslation>['t']): string {
  switch (key) {
    case 'customers':
      return t('globalSearch.customers.heading');
    case 'visits':
      return t('globalSearch.visits.heading');
    case 'analyses':
      return t('globalSearch.analyses.heading');
    case 'payments':
      return t('globalSearch.payments.heading');
  }
}

/**
 * Renders the record-category sections for the host search screen.
 *
 * `range` (period + search consistency wave): a present pair is threaded to
 * EVERY probe — the server narrows visits by visitAt, analyses by the parent
 * visit instant and payments by paidAt, so no dated screen ever shows a row
 * from outside the selected period. Customers carry NO date dimension, so
 * their section is REMOVED from dated screens instead of pretending it was
 * filtered — an un-filtered customer list under a dated table would violate
 * the «every result satisfies every condition» contract.
 */
export function GlobalSearchSections({
  q,
  range,
}: {
  q: string;
  /** Optional applied period (ISO instants) scoping the dated sections. */
  range?: { from: string; to: string };
}): React.JSX.Element | null {
  const { t } = useTranslation();

  // A search is ACTIVE only for text ≥ 2 chars (shorter probes reject 422).
  const applied = q.trim().length >= 2 ? q.trim() : '';

  const customersColumns = useCustomersColumns({ withOpenColumn: false });
  const visitColumns = useVisitColumns({ withOpenColumn: false });
  const paymentsColumns = usePaymentsColumns({ variant: 'search' });

  const dateScoped = range !== undefined;
  const customers = useSectionState(applied, 'customers', undefined, !dateScoped);
  const visits = useSectionState(applied, 'visits', range);
  const payments = useSectionState(applied, 'payments', range);
  const sections = dateScoped ? [visits, payments] : [customers, visits, payments];

  const labels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (page, totalPages) => t('pagination.pageInfo', { page, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  if (applied === '') {
    return null;
  }

  // Sections that ALL landed empty are silent — the host page covers «empty».
  // An errored section keeps the container honest (its own error card).
  const anyLoading = sections.some((section) => section.query.isLoading);
  const allLoaded = sections.every((section) => section.query.data !== undefined);
  if (!anyLoading && allLoaded && sections.every((section) => (section.total ?? 0) === 0)) {
    return null;
  }

  return (
    <div className="lms-global-search__sections">
      {anyLoading ? (
        <div role="status" aria-live="polite" className="lms-report-refresh">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}

      {dateScoped ? null : (
        <section aria-label={t('globalSearch.customers.heading')} className="lms-global-search__section">
          <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
            {t('globalSearch.customers.heading')}
            {customers.total !== undefined && customers.total > 0 ? (
              <span className="lms-global-search__count">
                {t('globalSearch.matching', {
                  count: customers.total,
                  shown: Math.min(customers.rows?.length ?? 0, customers.total),
                })}
              </span>
            ) : null}
          </h2>
          {sectionBody(customers, customersColumns, labels, t)}
        </section>
      )}

      <section aria-label={t('globalSearch.visits.heading')} className="lms-global-search__section">
        <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
          {t('globalSearch.visits.heading')}
          {visits.total !== undefined && visits.total > 0 ? (
            <span className="lms-global-search__count">
              {t('globalSearch.matching', {
                count: visits.total,
                shown: Math.min(visits.rows?.length ?? 0, visits.total),
              })}
            </span>
          ) : null}
        </h2>
        {sectionBody(visits, visitColumns, labels, t)}
      </section>

      <section aria-label={t('globalSearch.payments.heading')} className="lms-global-search__section">
        <h2 className="lms-page-header__subtitle" style={{ margin: 0 }}>
          {t('globalSearch.payments.heading')}
          {payments.total !== undefined && payments.total > 0 ? (
            <span className="lms-global-search__count">
              {t('globalSearch.matching', {
                count: payments.total,
                shown: Math.min(payments.rows?.length ?? 0, payments.total),
              })}
            </span>
          ) : null}
        </h2>
        {sectionBody(payments, paymentsColumns, labels, t)}
      </section>
    </div>
  );
}

/** One section's body: error card / skeleton / empty line / shared + paginated table. */
function sectionBody<Row extends { id: string }>(
  section: SectionState,
  columns: Array<TableColumn<Row>>,
  labels: PaginationLabels,
  /** Localized strings for the surrounding states (never money/date forms). */
  t: ReturnType<typeof useTranslation>['t'],
): React.JSX.Element {
  if (section.query.isError) {
    return (
      <ErrorState
        title={t('errors.loadFailedTitle')}
        description={describeApiError(section.query.error).message}
        retryLabel={t('errors.retry')}
        onRetry={() => void section.query.refetch()}
      />
    );
  }

  if (section.query.isLoading) {
    return <Skeleton variant="table" lines={3} />;
  }

  const total = section.total ?? 0;
  if (total === 0) {
    return (
      <p className="lms-report-meta" style={{ margin: 0 }}>
        {t('globalSearch.categoryEmpty')}
      </p>
    );
  }

  const rows = (section.rows ?? []) as unknown as Row[];
  return (
    <Table<Row>
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      caption={sectionHeading(section.key, t)}
      zebra={true}
      emptyTitle={t('table.empty')}
      footer={sectionFooter(section, labels)}
    />
  );
}

/** The pager footer (exact meta; page 1 resets on a page-size change). */
function sectionFooter(section: SectionState, labels: PaginationLabels): React.JSX.Element {
  return (
    <PaginationFooter
      meta={sectionMeta(section)}
      pageSize={section.pageSize}
      onPageChange={section.setPage}
      onPageSizeChange={(next) => {
        section.setPageSize(next);
        section.setPage(1);
      }}
      labels={labels}
    />
  );
}
