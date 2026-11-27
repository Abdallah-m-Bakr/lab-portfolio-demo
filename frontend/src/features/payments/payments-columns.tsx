import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TableColumn } from '../../components';
import type { PaymentWithVisitContextRecord } from '../../api/payments';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import { useLanguage } from '../../components/TotalsBand';

/**
 * SHARED payments table columns (the search-completion wave): ONE factory
 * renders the collections report table AND the global-search payments
 * section, so paidAt/money formatting can never drift apart. The rows reuse
 * the domain `PaymentWithVisitContextRecord` (the /payments range row) —
 * the client renders the SAME server rows on screen and in search.
 *
 * Options:
 * - `variant: 'collection'`: the report layout (customer, #visit link,
 *   method, paid date, amount);
 * - `variant: 'search'`: the compact search layout (paid date first, the
 *   date ITSELF links to the visit) — same formatters, smaller order.
 */

export interface PaymentsColumnsOptions {
  variant?: 'collection' | 'search';
}

const METHOD_LABEL = (row: PaymentWithVisitContextRecord): string => `${row.methodName} (${row.methodCode})`;

export function usePaymentsColumns(
  options: PaymentsColumnsOptions = {},
): Array<TableColumn<PaymentWithVisitContextRecord>> {
  const { t } = useTranslation();
  const language = useLanguage();
  const { variant = 'collection' } = options;
  const link = variant === 'collection';

  return useMemo<Array<TableColumn<PaymentWithVisitContextRecord>>>(
    () =>
      link
        ? [
            {
              key: 'customer',
              header: t('reportsScreen.collections.columns.customer'),
              render: (row) => row.customerName,
            },
            {
              key: 'visitId',
              header: t('reportsScreen.collections.columns.visit'),
              render: (row) => (
                <Link to={`/visits/${row.visitId}`} className="lms-nowrap">
                  {`#${row.visitId}`}
                </Link>
              ),
            },
            {
              key: 'methodName',
              header: t('reportsScreen.collections.columns.method'),
              render: METHOD_LABEL,
            },
            {
              key: 'paidAt',
              header: t('reportsScreen.collections.columns.paidAt'),
              render: (row) => formatDateTime(row.paidAt, language),
            },
            {
              key: 'amount',
              header: t('reportsScreen.collections.columns.amount'),
              numeric: true,
              render: (row) => formatMoney(row.amount, language),
            },
          ]
        : [
            {
              key: 'paidAt',
              header: t('reportsScreen.collections.columns.paidAt'),
              render: (row) => (
                <Link to={`/visits/${row.visitId}`}>{formatDateTime(row.paidAt, language)}</Link>
              ),
            },
            {
              key: 'customerName',
              header: t('reportsScreen.collections.columns.customer'),
              render: (row) => row.customerName,
            },
            {
              key: 'methodName',
              header: t('reportsScreen.collections.columns.method'),
              render: METHOD_LABEL,
            },
            {
              key: 'amount',
              header: t('reportsScreen.collections.columns.amount'),
              numeric: true,
              render: (row) => formatMoney(row.amount, language),
            },
          ],
    [link, t, language],
  );
}
