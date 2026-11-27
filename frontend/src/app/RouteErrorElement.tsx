import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '../components';

/**
 * Route-level error boundary (wave FR-UX-003): an unexpected render/data
 * crash inside a route never leaves a blank screen — the localized shell
 * offers Reload (primary) then Back-home; the health status stays visible in
 * AppLayout (this element covers the routed area only). Router-internal HR
 * errors keep their status text; anything else maps to the generic
 * load-failure wording (raw exception text NEVER renders).
 */
export function RouteErrorElement(): React.JSX.Element {
  const { t } = useTranslation();
  const error = useRouteError();
  const navigate = useNavigate();

  const title =
    isRouteErrorResponse(error) && error.status === 404 ? t('api.NOT_FOUND') : t('errors.loadFailedTitle');

  return (
    <div className="lms-main__inner">
      <ErrorState
        title={title}
        description={t('routeError.description')}
        retryLabel={t('routeError.reload')}
        onRetry={() => window.location.reload()}
        actionLabel={t('routeError.goHome')}
        onAction={() => navigate('/')}
      />
    </div>
  );
}
