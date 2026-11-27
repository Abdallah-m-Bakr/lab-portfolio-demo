import type { LucideIcon } from './icons';
import { Icon, RefreshCw, AlertOctagon } from './icons';
import './error-state.css';

/**
 * ErrorState (DESIGN_SYSTEM §7): icon + title + description + Retry for data
 * fetches (or a caller-provided action). The message is fully localized from
 * the backend `messageKey` (mapped by api/errorMapping) or a caller string —
 * raw exception details never reach this component.
 */

export interface ErrorStateProps {
  title: string;
  description: string;
  /** Retry handler for data fetches; renders the localized Retry button. */
  onRetry?: () => void;
  retryLabel?: string;
  icon?: LucideIcon;
  /** Localized "Go back"-style action instead/in addition to retry. */
  actionLabel?: string;
  onAction?: () => void;
}

export function ErrorState({
  title,
  description,
  onRetry,
  retryLabel,
  icon = AlertOctagon,
  actionLabel,
  onAction,
}: ErrorStateProps): React.JSX.Element {
  return (
    <div role="alert" className="lms-error-state">
      <span className="lms-error-state__icon" aria-hidden="true">
        <Icon icon={icon} size="lg" />
      </span>
      <p className="lms-error-state__title">{title}</p>
      <p className="lms-error-state__desc">{description}</p>
      <div className="lms-error-state__actions">
        {onRetry !== undefined ? (
          <button type="button" className="lms-btn lms-btn--outline lms-btn--md" onClick={onRetry}>
            <Icon icon={RefreshCw} size="sm" />
            {retryLabel}
          </button>
        ) : null}
        {actionLabel !== undefined && onAction !== undefined ? (
          <button type="button" className="lms-btn lms-btn--ghost lms-btn--md" onClick={onAction}>
            {actionLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
