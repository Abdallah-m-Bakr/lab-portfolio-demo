import type { LucideIcon } from './icons';
import { Icon } from './icons';
import './empty-state.css';

/**
 * EmptyState (DESIGN_SYSTEM §7): illustrative ICON only (not artwork),
 * title 16px/600, muted 14px description, optional localized action button.
 * The icon (when present) is decorative (`aria-hidden`) — the title carries
 * meaning.
 */

export interface EmptyStateProps {
  title: string;
  description?: string;
  /** Optional decorative glyph (e.g. ClipboardPlus) — sm/md/lg per §10. */
  icon?: LucideIcon;
  /** Optional localized action label + handler. */
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className="lms-empty">
      {icon !== undefined ? (
        <span className="lms-empty__icon" aria-hidden="true">
          <Icon icon={icon} size="lg" />
        </span>
      ) : null}
      <p className="lms-empty__title">{title}</p>
      {description !== undefined ? <p className="lms-empty__desc">{description}</p> : null}
      {actionLabel !== undefined && onAction !== undefined ? (
        <button type="button" className="lms-btn lms-btn--primary lms-btn--md" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
