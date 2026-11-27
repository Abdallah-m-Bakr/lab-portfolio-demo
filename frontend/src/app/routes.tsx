import { createBrowserRouter } from 'react-router-dom';
import { AppLayout } from './AppLayout';
import { CustomerDetailPage, CustomersPage } from '../features/customers';
import { HomePage } from '../features/home';
import { NewVisitPage, VisitDetailPage, VisitsPage } from '../features/visits';
import { AnalysesSearchPage } from '../features/search';
import { reportRoutes } from '../features/reports';
import { NotFoundPage } from '../pages/NotFoundPage';
import { ShowcasePage } from '../pages/ShowcasePage';
import { RouteErrorElement } from './RouteErrorElement';

/**
 * Phase 05 routes (TASK §4.5 state doc): the Phase 04 approved routes remain,
 * plus the Home Dashboard (DR-36) as the index `/` with its `/home` page alias,
 * the visits list route, and the real detail screens for customers/visits.
 * Phase 06 enables the reports section (collections + outstanding sub-routes);
 * the wave's standalone global-search page `/search` was RETIRED per the
 * operator note — its capability lives inside the analyses-search field.
 * Route-level error boundaries remain (the crash shell renders localized +
 * retry, never blank). Unknown paths fall back to the dashboard.
 */
export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter([
    {
      path: '/',
      element: <AppLayout />,
      errorElement: <RouteErrorElement />,
      children: [
        { index: true, element: <HomePage /> },
        { path: 'home', element: <HomePage /> },
        { path: 'customers', element: <CustomersPage /> },
        { path: 'customers/:id', element: <CustomerDetailPage /> },
        { path: 'visits', element: <VisitsPage /> },
        { path: 'visits/new', element: <NewVisitPage /> },
        { path: 'visits/:id', element: <VisitDetailPage /> },
        { path: 'search/analyses', element: <AnalysesSearchPage /> },
        ...reportRoutes(),
        { path: 'dev/ui', element: <ShowcasePage /> },
        // QA6 additions: unknown paths render the dedicated 404 page (never a
        // blank shell, never Vercel's default, never a silent redirect home).
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ]);
}
