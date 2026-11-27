import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TableColumn } from '../../components';
import type { CustomerRecord } from '../../api/customers';
import { formatDateTime } from '../../i18n/formatters';
import { useLanguage } from '../../components/TotalsBand';

/**
 * SHARED customers table columns (the search-completion wave): ONE factory
 * renders the /customers page table AND the global-search customers section,
 * so wording, money/date formats and row behaviour can never drift apart.
 * The rows reuse the domain `CustomerRecord` verbatim — the client renders
 * the SAME server rows on screen and in search, never a local re-shape.
 *
 * Options:
 * - `withOpenColumn` (list pages): the action-only «فتح» trailing column — it
 *   carries no data so compact contexts (search results) drop it: the name
 *   cell already links to the record.
 */

export interface CustomersColumnsOptions {
  withOpenColumn?: boolean;
}

export function useCustomersColumns(
  options: CustomersColumnsOptions = {},
): Array<TableColumn<CustomerRecord>> {
  const { t } = useTranslation();
  const language = useLanguage();
  const { withOpenColumn = true } = options;

  return useMemo<Array<TableColumn<CustomerRecord>>>(() => {
    const columns: Array<TableColumn<CustomerRecord>> = [
      {
        key: 'name',
        header: t('customersScreen.table.name'),
        render: (row) => <Link to={`/customers/${row.id}`}>{row.name}</Link>,
      },
      { key: 'phone', header: t('customersScreen.table.phone'), render: (row) => row.phone },
      {
        key: 'createdAt',
        header: t('customersScreen.table.createdAt'),
        render: (row) => formatDateTime(row.createdAt, language),
      },
    ];
    if (withOpenColumn) {
      // Action-only column (no data): the name cell already links to the record.
      columns.push({
        key: 'open',
        header: '',
        width: '96px',
        render: (row) => (
          <Link to={`/customers/${row.id}`} className="lms-nowrap">
            {t('customersScreen.openDetail')}
          </Link>
        ),
      });
    }
    return columns;
  }, [t, language, withOpenColumn]);
}
