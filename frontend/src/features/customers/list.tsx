import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  ErrorState,
  PageHeader,
  PaginationFooter,
  SearchField,
  Skeleton,
  Table,
  type PaginationLabels,
} from '../../components';
import { listCustomers, type CustomerRecord } from '../../api/customers';
import { describeApiError } from '../../api/errorMapping';
import type { Language } from '../../i18n';
import { useDebouncedValue } from '../../lib/hooks';
import { useCustomersColumns } from './customers-columns';
import { CustomerFormDialog } from './customer-form';
import './customers.css';

/**
 * Customers list screen (Phase 05 — FR-CUST-006/007 + A-25):
 * - debounced (300ms) case-insensitive name OR phone probe (`q`);
 * - server pagination per the stable meta envelope; the LOADING state renders
 *   the shared Skeleton (Card+table lines) INSTEAD of the table — Loading,
 *   Success, Empty and Error are separate states, so the «لا يوجد بيانات»
 *   empty title never appears while a request is still in flight (A-25
 *   loading-truthfulness, unified with the other list tables);
 * - `?new=1` (home quick action) opens the create dialog exactly once;
 * - rows link to the customer record; mutations live on the detail screen.
 * Data failures render the localized ErrorState with retry — never fake rows.
 */

export function CustomersPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';

  const [searchText, setSearchText] = useState(searchParams.get('q') ?? '');
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);

  const debounced = useDebouncedValue(searchText, 300);

  useEffect(() => {
    setPage(1);
  }, [debounced, pageSize]);

  const paginationLabels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (page, totalPages) => t('pagination.pageInfo', { page, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  // `?new=1` from the home dashboard: open the create dialog once, then
  // normalize the URL so a refresh doesn't pop the dialog again.
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setDialogOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const listQuery = useQuery({
    queryKey: ['customers-list', debounced, page, pageSize],
    queryFn: () =>
      listCustomers({
        q: debounced === '' ? undefined : debounced,
        page,
        pageSize,
      }),
  });

  const rows = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;

  // SHARED columns (search-completion wave): the exact same factory renders
  // the global-search customers section — wording/formats cannot drift apart.
  const columns = useCustomersColumns();

  return (
    <>
      <PageHeader
        title={t('page.customers.title')}
        subtitle={t('page.customers.subtitle')}
        actions={
          <Button variant="primary" size="md" onClick={() => setDialogOpen(true)}>
            {t('customersScreen.addButton')}
          </Button>
        }
      />

      <div className="lms-customers-toolbar">
        <SearchField
          label={t('customersScreen.searchLabel')}
          value={searchText}
          onValueChange={(value) => setSearchText(value)}
          onClear={() => setSearchText('')}
          clearLabel={t('search.clear')}
          placeholder={t('customersScreen.searchPlaceholder')}
        />
      </div>

      {listQuery.isError ? (
        <ErrorState
          title={t('errors.loadFailedTitle')}
          description={describeApiError(listQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void listQuery.refetch()}
        />
      ) : listQuery.isPending ? (
        // Loading (first fetch of THIS list key): the shimmering table
        // skeleton stands in for the rows — the empty table (and its «لا
        // يوجد بيانات لعرضها») is a SUCCESS statement and stays hidden
        // until the data has actually landed.
        <Card elevated={false}>
          <Skeleton variant="table" lines={6} />
        </Card>
      ) : (
        <Table<CustomerRecord>
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          caption={t('page.customers.title')}
          emptyTitle={t('table.empty')}
          zebra={true}
          footer={
            meta !== undefined ? (
              <PaginationFooter
                meta={meta}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(next) => setPageSize(next)}
                labels={paginationLabels}
              />
            ) : undefined
          }
        />
      )}

      <CustomerFormDialog
        open={dialogOpen}
        title={t('customersScreen.form.createTitle')}
        submitLabel={t('customersScreen.form.save')}
        savingLabel={t('customersScreen.form.saving')}
        nameFieldLabel={t('customersScreen.form.name')}
        phoneFieldLabel={t('customersScreen.form.phone')}
        cancelLabel={t('dialog.cancel')}
        requiredMark={t('input.requiredMark')}
        duplicateWarningTemplate={t('customersScreen.warnings.duplicatePhone')}
        otherWarningTemplate={t('customersScreen.warnings.other')}
        namesSeparator={language === 'en' ? ', ' : '، '}
        closeLabel={t('customersScreen.form.closeLabel')}
        onCancel={() => setDialogOpen(false)}
        onSuccess={(record) => {
          setDialogOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['customers-list'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          navigate(`/customers/${record.id}`);
        }}
      />
    </>
  );
}
