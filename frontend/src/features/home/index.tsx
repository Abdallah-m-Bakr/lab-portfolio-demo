import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getDashboardOverview } from '../../api/dashboard';
import { listVisits } from '../../api/visits';
import { describeApiError } from '../../api/errorMapping';
import { buildDashboardWindows, type DashboardWindows } from '../../lib/dashboard-windows';
import { KpiGrid } from './KpiGrid';
import { VisitsChart } from './VisitsChart';
import {
  Button,
  Card,
  ErrorState,
  OutstandingCell,
  PageHeader,
  Skeleton,
  Table,
  TotalStateBadge,
  type TableColumn,
} from '../../components';
import { formatDateTime, formatMoney } from '../../i18n/formatters';
import type { Language } from '../../i18n';
import type { VisitListItemRecord } from '../../api/visits';
import './home.css';

/**
 * Home Dashboard (Phase 05 — DR-36..DR-38, acceptance A-22..A-24; reworked
 * per the operator note): - six KPI figures come straight from
 * `GET /api/v1/dashboard`, computed by the server over the client's
 * local-calendar windows (no client sums); - the 7-day chart bars show the
 * same response's `days` array (responsive on narrow phones); - quick
 * actions: new visit + visits-list + analyses-search ONLY — «إضافة عميل» is
 * deliberately absent from the home surface (customers are added through the
 * flows that need them), and the standalone global-search shortcut is gone
 * (its capability lives in the analyses-search field); - the five latest
 * visits (GET /visits?pageSize=5) show WHICH analyses ran with their exact
 * financial values (server lineItems) and link to their details. Any load
 * failure renders the localized ErrorState with retry — no fake figures are
 * ever rendered.
 */

const RECENT_PAGE_SIZE = 5;

function isEn(language: string): language is Language {
  return language === 'en';
}

export function HomePage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const language: Language = isEn(i18n.language) ? 'en' : 'ar';

  // Windows are pure local-calendar work; memoize per render cycle — they only
  // change when the calendar day changes (a remount or refetch picks it up).
  const windows: DashboardWindows = useMemo(() => buildDashboardWindows(), []);

  const overviewQuery = useQuery({
    queryKey: ['dashboard', windows.days[0]?.start ?? ''],
    queryFn: () => getDashboardOverview(windows),
  });

  const recentQuery = useQuery({
    queryKey: ['visits', 'recent', RECENT_PAGE_SIZE],
    queryFn: () => listVisits({ page: 1, pageSize: RECENT_PAGE_SIZE }),
  });

  const handleRefresh = (): void => {
    void overviewQuery.refetch();
    void recentQuery.refetch();
  };

  const namesSeparator = language === 'en' ? ', ' : '، ';

  const recentColumns: Array<TableColumn<VisitListItemRecord>> = [
    {
      key: 'visitAt',
      header: t('home.recent.visitAt'),
      render: (row) => formatDateTime(row.visitAt, language),
    },
    { key: 'customerName', header: t('home.recent.customer') },
    {
      key: 'patientAge',
      header: t('home.recent.age'),
      numeric: true,
      width: '72px',
      render: (row) => (row.patientAge === null ? '—' : String(row.patientAge)),
    },
    {
      key: 'doctorName',
      header: t('home.recent.doctor'),
      render: (row) => row.doctorName ?? '—',
    },
    {
      key: 'lineItems',
      header: t('home.recent.items'),
      // Server analysisNames verbatim (count + names) — the same rows the
      // visit record holds, never a placeholder or a client-side guess.
      render: (row) => {
        if (row.lineItems.length === 0) {
          return '—';
        }
        const count = row.lineItems.length > 1 ? ` (${row.lineItems.length})` : '';
        return `${count} ${row.lineItems.map((item) => item.name).join(namesSeparator)}`.trimStart();
      },
    },
    {
      key: 'totals.visitTotal',
      header: t('home.recent.total'),
      numeric: true,
      render: (row) => (
        <>
          {formatMoney(row.totals.visitTotal, language)}
          <TotalStateBadge totals={row.totals} />
        </>
      ),
    },
    {
      key: 'totals.paid',
      header: t('home.recent.paid'),
      numeric: true,
      render: (row) => formatMoney(row.totals.paid, language),
    },
    {
      key: 'totals.outstanding',
      header: t('home.recent.outstanding'),
      numeric: true,
      // Completion DR-66: a positive remaining balance is visually emphasized.
      render: (row) => <OutstandingCell value={row.totals.outstanding} />,
    },
    {
      key: 'open',
      header: '',
      width: '64px',
      render: (row) => <Link to={`/visits/${row.id}`}>{t('visitsScreen.table.open')}</Link>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('page.home.title')}
        subtitle={t('page.home.subtitle')}
        actions={
          <Button variant="outline" size="sm" onClick={handleRefresh} aria-label={t('home.refresh')}>
            {t('home.refresh')}
          </Button>
        }
      />

      <div className="lms-home-stack">
        <section aria-label={t('home.quickActions.title')} className="lms-home-actions">
          <span className="lms-page-header__subtitle" style={{ margin: 0 }}>
            {t('home.quickActions.title')}
          </span>
          <Button variant="primary" size="md" onClick={() => navigate('/visits/new')}>
            {t('home.quickActions.newVisit')}
          </Button>
          <Button variant="outline" size="md" onClick={() => navigate('/visits')}>
            {t('home.quickActions.viewVisits')}
          </Button>
          <Button variant="outline" size="md" onClick={() => navigate('/search/analyses')}>
            {t('nav.searchAnalyses')}
          </Button>
        </section>

        {overviewQuery.isLoading ? (
          <div className="lms-home-kpis" aria-hidden="true">
            {Array.from({ length: 6 }, (_item, index) => (
              <Card key={index} elevated={false}>
                <Skeleton lines={2} />
              </Card>
            ))}
          </div>
        ) : overviewQuery.isError ? (
          <Card elevated={false}>
            <ErrorState
              title={t('errors.loadFailedTitle')}
              description={
                // Truthful per-cause message (api.DATABASE_UNAVAILABLE names the
                // unreachable database specifically); the generic load-failure
                // text stays the fallback.
                describeApiError(overviewQuery.error).message || t('errors.loadFailedDesc')
              }
              retryLabel={t('errors.retry')}
              onRetry={() => void overviewQuery.refetch()}
            />
          </Card>
        ) : overviewQuery.data !== undefined ? (
          <KpiGrid overview={overviewQuery.data.data} />
        ) : null}

        {overviewQuery.data !== undefined ? (
          <VisitsChart days={overviewQuery.data.data.days} windowDays={windows.days} />
        ) : null}

        <section aria-label={t('home.recent.title')} className="lms-home-recent">
          {recentQuery.isLoading ? (
            <div style={{ padding: 'var(--space-4)' }} aria-hidden="true">
              <Skeleton variant="table" lines={4} />
            </div>
          ) : recentQuery.isError ? (
            <div style={{ padding: 'var(--space-4)' }}>
              <ErrorState
                title={t('errors.loadFailedTitle')}
                description={describeApiError(recentQuery.error).message || t('errors.loadFailedDesc')}
                retryLabel={t('errors.retry')}
                onRetry={() => void recentQuery.refetch()}
              />
            </div>
          ) : recentQuery.data !== undefined ? (
            <Table<VisitListItemRecord>
              columns={recentColumns}
              rows={recentQuery.data.data}
              getRowId={(row) => row.id}
              caption={t('home.recent.title')}
              emptyTitle={t('table.empty')}
              zebra={true}
              footer={
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Link to="/visits">{t('home.recent.viewAll')}</Link>
                </div>
              }
            />
          ) : null}
        </section>
      </div>
    </>
  );
}
