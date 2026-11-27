import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '../components';
import './not-found.css';

/**
 * Dedicated 404 page (QA6 operator additions): a friendly, themed, responsive
 * NOT-FOUND screen for unknown paths — never Vercel's default page, never a
 * blank shell, never a silent redirect home. Offers Home + browser-back, and
 * mirrors RTL/LTR with the active language.
 */
export function NotFoundPage(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="lms-notfound" role="alert">
      <p className="lms-notfound__code" aria-hidden="true">
        404
      </p>
      <h1 className="lms-notfound__title">{t('errors.notFoundTitle')}</h1>
      <p className="lms-notfound__body">{t('errors.notFoundBody')}</p>
      <div className="lms-notfound__actions">
        <Button variant="primary" size="md" onClick={() => navigate('/')}>
          {t('errors.notFoundHome')}
        </Button>
        <Button variant="outline" size="md" onClick={() => navigate(-1)}>
          {t('errors.notFoundBack')}
        </Button>
      </div>
    </div>
  );
}
