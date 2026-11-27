import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { OutstandingCell, TotalStateBadge, type TableColumn } from '../../components';
import type { VisitListItemRecord } from '../../api/visits';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { useLanguage } from '../../components/TotalsBand';

/**
 * SHARED visits table columns (the search-completion wave): ONE factory
 * renders the /visits page table AND the global-search visits section, so the
 * total chips / money formats / line-item listing can never drift apart. The
 * rows reuse the domain `VisitListItemRecord` verbatim (full financial
 * envelope incl. the manual/partial total chips) — the client renders the
 * SAME server rows on screen and in search, never a local re-shape.
 *
 * Options:
 * - `withOpenColumn` (list pages): the action-only «فتح» trailing column — it
 *   carries no data so compact contexts (search results) drop it: the
 *   visit-date cell already links to the record.
 */

export interface VisitsColumnsOptions {
  withOpenColumn?: boolean;
}

export function useVisitColumns(options: VisitsColumnsOptions = {}): Array<TableColumn<VisitListItemRecord>> {
  const { t } = useTranslation();
  const language = useLanguage();
  const { withOpenColumn = true } = options;

  return useMemo<Array<TableColumn<VisitListItemRecord>>>(() => {
    const columns: Array<TableColumn<VisitListItemRecord>> = [
      {
        key: 'visitAt',
        header: t('visitsScreen.table.visitAt'),
        render: (row) => <Link to={`/visits/${row.id}`}>{formatDateTime(row.visitAt, language)}</Link>,
      },
      { key: 'customerName', header: t('visitsScreen.table.customer'), render: (row) => row.customerName },
      {
        key: 'patientAge',
        header: t('visitsScreen.table.age'),
        numeric: true,
        width: '72px',
        render: (row) => (row.patientAge === null ? '—' : String(row.patientAge)),
      },
      {
        key: 'doctorName',
        header: t('visitsScreen.table.doctor'),
        render: (row) => row.doctorName ?? '—',
      },
      {
        key: 'lineItems',
        header: t('visitsScreen.table.items'),
        // Analysis names verbatim from the server rows (count + names) — the
        // same values the visit record holds, never a count-only summary.
        render: (row) => {
          if (row.lineItems.length === 0) {
            return '—';
          }
          const count = row.lineItems.length > 1 ? ` (${row.lineItems.length})` : '';
          return `${count} ${row.lineItems.map((item) => item.name).join('، ')}`.trimStart();
        },
      },
      {
        key: 'totalsCounter',
        header: t('visitsScreen.table.total'),
        numeric: true,
        render: (row) => (
          <>
            {formatMoney(row.totals.visitTotal, language)}
            <TotalStateBadge totals={row.totals} />
          </>
        ),
      },
      {
        key: 'totalsCounterPaid',
        header: t('visitsScreen.table.paid'),
        numeric: true,
        render: (row) => formatMoney(row.totals.paid, language),
      },
      {
        key: 'totalsCounterOutstanding',
        header: t('visitsScreen.table.outstanding'),
        numeric: true,
        // Completion DR-66: a positive remaining balance is visually emphasized.
        render: (row) => <OutstandingCell value={row.totals.outstanding} />,
      },
    ];
    if (withOpenColumn) {
      // Action-only column (no data): the visit-date cell already links.
      columns.push({
        key: 'open',
        header: '',
        width: '64px',
        render: (row) => <Link to={`/visits/${row.id}`}>{t('visitsScreen.table.open')}</Link>,
      });
    }
    return columns;
  }, [t, language, withOpenColumn]);
}
