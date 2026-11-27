import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  ConfirmDialog,
  ErrorState,
  PaginationFooter,
  Spinner,
  Table,
  TotalStateBadge,
  type PaginationLabels,
  type TableColumn,
} from '../../components';
import { getCustomer, deleteCustomer } from '../../api/customers';
import { listCustomerVisits, type VisitListItemRecord } from '../../api/visits';
import { ApiError } from '../../api/client';
import { describeApiError } from '../../api/errorMapping';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import type { Language } from '../../i18n';
import { CustomerFormDialog } from './customer-form';
import './customers.css';

/**
 * Customer record screen (Phase 05 — FR-CUST-008/009 + acceptance A-26/A-30):
 * - identity panel (name/phone/created) with edit dialog + delete confirm;
 * - deletion is restrict-first (DR-04): 409 RELATED_RECORDS_EXIST (visits
 *   exist) shows the localized API message and keeps everything intact;
 * - visit history (paginated, server-driven) links into visit records.
 * Loading/failure states never fake data; the 404 maps to the localized
 * envelope (CUSTOMER_NOT_FOUND).
 */

/**
 * Visit history default page size (TASK §4.6: every paginated surface
 * shares the `PaginationFooter` with the 20 default).
 */

export function CustomerDetailPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const language: Language = i18n.language === 'en' ? 'en' : 'ar';
  const customerId = params.id ?? '';

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteInFlight, setDeleteInFlight] = useState(false);
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [visitsPage, setVisitsPage] = useState(1);
  const [visitsPageSize, setVisitsPageSize] = useState(20);

  const customerQuery = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => getCustomer(customerId),
    enabled: customerId !== '',
  });

  const visitsQuery = useQuery({
    queryKey: ['customer-visits', customerId, visitsPage, visitsPageSize],
    queryFn: () => listCustomerVisits(customerId, { page: visitsPage, pageSize: visitsPageSize }),
    enabled: customerId !== '',
  });

  const customer = customerQuery.data?.data;
  const visitMeta = visitsQuery.data?.meta;

  const paginationLabels: PaginationLabels = {
    prev: t('pagination.prev'),
    next: t('pagination.next'),
    prevAria: t('pagination.prevAria'),
    nextAria: t('pagination.nextAria'),
    navAria: t('pagination.navAria'),
    pageInfo: (page, totalPages) => t('pagination.pageInfo', { page, totalPages }),
    pageSizeLabel: t('pagination.pageSizeLabel'),
  };

  const visitColumns: Array<TableColumn<VisitListItemRecord>> = [
    {
      key: 'visitAt',
      header: t('visitsScreen.table.visitAt'),
      render: (row) => <Link to={`/visits/${row.id}`}>{formatDateTime(row.visitAt, language)}</Link>,
    },
    { key: 'lineItemCount', header: t('visitsScreen.table.items'), numeric: true, width: '96px' },
    {
      key: 'totals.visitTotal',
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
      key: 'open',
      header: '',
      width: '64px',
      render: (row) => <Link to={`/visits/${row.id}`}>{t('visitsScreen.table.open')}</Link>,
    },
  ];

  if (customerId === '') {
    return (
      <ErrorState
        title={t('api.CUSTOMER_NOT_FOUND')}
        description={t('errors.loadFailedDesc')}
        actionLabel={t('customersScreen.detail.back')}
        onAction={() => navigate('/customers')}
      />
    );
  }

  const removal = async (): Promise<void> => {
    if (customer === undefined || deleteInFlight) {
      return;
    }
    setDeleteInFlight(true);
    setActionError(undefined);
    try {
      await deleteCustomer(customer.id);
      void queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate('/customers');
    } catch (error) {
      setActionError(describeApiError(error).message);
      setConfirmDeleteOpen(false);
    } finally {
      setDeleteInFlight(false);
    }
  };

  return (
    <>
      <div className="lms-customer-detail__head">
        <Link to="/customers" className="lms-customer-detail__back">
          {t('customersScreen.detail.back')}
        </Link>
      </div>

      {customerQuery.isLoading ? (
        <div role="status" aria-live="polite">
          <Spinner label={t('button.loading')} size="lg" />
        </div>
      ) : customerQuery.isError ? (
        <ErrorState
          title={
            customerQuery.error instanceof ApiError && customerQuery.error.statusCode === 404
              ? t('api.CUSTOMER_NOT_FOUND')
              : t('errors.loadFailedTitle')
          }
          description={describeApiError(customerQuery.error).message}
          retryLabel={t('errors.retry')}
          onRetry={() => void customerQuery.refetch()}
          actionLabel={t('customersScreen.detail.back')}
          onAction={() => navigate('/customers')}
        />
      ) : customer !== undefined ? (
        <div className="lms-customer-detail">
          <section aria-label={customer.name} className="lms-card">
            <dl className="lms-customer-detail__fields">
              <div>
                <dt className="lms-input__label">{t('customersScreen.form.name')}</dt>
                <dd>{customer.name}</dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('customersScreen.form.phone')}</dt>
                <dd dir="ltr">{customer.phone}</dd>
              </div>
              <div>
                <dt className="lms-input__label">{t('customersScreen.table.createdAt')}</dt>
                <dd>{formatDateTime(customer.createdAt, language)}</dd>
              </div>
            </dl>
            <div className="lms-customer-detail__head">
              <nav
                aria-label={t('customersScreen.detail.back')}
                style={{ display: 'flex', gap: 'var(--space-2)' }}
              >
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  {t('customersScreen.detail.edit')}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setActionError(undefined);
                    setConfirmDeleteOpen(true);
                  }}
                >
                  {t('customersScreen.detail.remove')}
                </Button>
              </nav>
              <Button
                variant="primary"
                size="md"
                onClick={() => navigate(`/visits/new?customerId=${encodeURIComponent(customer.id)}`)}
              >
                {t('customersScreen.detail.newVisitCta')}
              </Button>
            </div>
            {actionError !== undefined ? (
              <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                {actionError}
              </p>
            ) : null}
          </section>

          <section aria-label={t('customersScreen.detail.history')} className="lms-card">
            {visitsQuery.isError ? (
              <ErrorState
                title={t('errors.loadFailedTitle')}
                description={describeApiError(visitsQuery.error).message}
                retryLabel={t('errors.retry')}
                onRetry={() => void visitsQuery.refetch()}
              />
            ) : visitsQuery.isLoading ? (
              <div role="status" aria-live="polite">
                <Spinner label={t('button.loading')} size="md" />
              </div>
            ) : (
              <Table<VisitListItemRecord>
                columns={visitColumns}
                rows={visitsQuery.data?.data ?? []}
                getRowId={(row) => row.id}
                caption={t('customersScreen.detail.history')}
                emptyTitle={t('customersScreen.detail.noVisits')}
                zebra={true}
                stickyHeader={true}
                footer={
                  visitMeta !== undefined ? (
                    <PaginationFooter
                      meta={visitMeta}
                      pageSize={visitsPageSize}
                      onPageChange={setVisitsPage}
                      onPageSizeChange={(next) => {
                        setVisitsPageSize(next);
                        setVisitsPage(1);
                      }}
                      labels={paginationLabels}
                    />
                  ) : undefined
                }
              />
            )}
          </section>
        </div>
      ) : null}

      <CustomerFormDialog
        open={editOpen}
        customer={customer}
        title={t('customersScreen.form.editTitle')}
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
        onCancel={() => setEditOpen(false)}
        onSuccess={() => {
          setEditOpen(false);
          void customerQuery.refetch();
          void queryClient.invalidateQueries({ queryKey: ['customers-list'] });
        }}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        danger={true}
        title={t('customersScreen.delete.title')}
        body={t('customersScreen.delete.body', { name: customer?.name ?? '' })}
        confirmLabel={t('customersScreen.delete.confirm')}
        cancelLabel={t('dialog.cancel')}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void removal()}
      />

      {visitMeta !== undefined && visitsQuery.isFetching ? (
        <div className="lms-customers-toolbar">
          <Spinner label={t('button.loading')} size="sm" />
        </div>
      ) : null}
    </>
  );
}
