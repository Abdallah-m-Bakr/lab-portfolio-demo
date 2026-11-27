import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, PageHeader } from '../components';
import { ClipboardPlus } from '../components/icons';

/**
 * Phase 04 placeholder route content (A-15: NO domain screens yet). Shows the
 * approved page header (localized per feature) + the pending-state
 * EmptyState; the real screens are built in Phases 05+.
 */
export function PendingScreen({
  feature,
  actions,
}: {
  feature: 'customers' | 'newVisit' | 'searchAnalyses' | 'reports';
  actions?: ReactNode;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader
        title={t(`page.${feature}.title`)}
        subtitle={t(`page.${feature}.subtitle`)}
        actions={actions}
      />
      <EmptyState icon={ClipboardPlus} title={t('pending.title')} description={t('pending.desc')} />
    </>
  );
}
