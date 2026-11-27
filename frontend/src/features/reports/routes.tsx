import { useTranslation } from 'react-i18next';
import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { PageHeader } from '../../components';
import { AnalysesReportView } from './analyses';
import { CollectionsView } from './collections';
import { OutstandingView } from './outstanding';
import { OverviewView } from './overview';
import { VisitsInPeriodView } from './visitsInPeriod';
import './reports.css';

/**
 * Reports section (Phase 06 groundwork + Phase 07 + wave FR-UX-007): the
 * views as sub-routes under /reports with a section-local tab navigation.
 * The wave front-adds the OPERATIONAL OVERVIEW (one period, every figure on
 * its own labeled axis) and the PER-ANALYSIS aggregates table; the tab labels
 * carry the axis names so headings stay unambiguous.
 *
 * Export wave: the print/PDF pair moved from this shared header INTO each
 * view's own header — every report exports under its own title, filter
 * info and full content, so a layout-level pair would be ambiguous.
 */

function ReportsLayout(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="lms-report-section">
      <PageHeader title={t('reportsScreen.title')} subtitle={t('reportsScreen.subtitle')} />
      <nav className="lms-report-tabs lms-print-hide" aria-label={t('reportsScreen.title')}>
        <NavLink to="/reports/overview" className="lms-report-tab">
          {t('reportsScreen.tabs.overview')}
        </NavLink>
        <NavLink to="/reports/collections" className="lms-report-tab">
          {t('reportsScreen.tabs.collections')}
        </NavLink>
        <NavLink to="/reports/outstanding" className="lms-report-tab">
          {t('reportsScreen.tabs.outstanding')}
        </NavLink>
        <NavLink to="/reports/visits" className="lms-report-tab">
          {t('reportsScreen.tabs.visits')}
        </NavLink>
        <NavLink to="/reports/analyses" className="lms-report-tab">
          {t('reportsScreen.tabs.analyses')}
        </NavLink>
      </nav>
      <Outlet />
    </div>
  );
}

export function reportRoutes(): Array<Record<string, unknown>> {
  return [
    {
      path: 'reports',
      element: <ReportsLayout />,
      children: [
        { index: true, element: <Navigate to="/reports/overview" replace /> },
        { path: 'overview', element: <OverviewView /> },
        { path: 'collections', element: <CollectionsView /> },
        { path: 'outstanding', element: <OutstandingView /> },
        { path: 'visits', element: <VisitsInPeriodView /> },
        { path: 'analyses', element: <AnalysesReportView /> },
      ],
    },
  ];
}
