import { Icon, Loader2 } from './icons';
import './spinner.css';

/**
 * Spinner (DESIGN_SYSTEM §7 "Loading indicators"): inline spinner for button
 * attachments and small async surfaces. Rotation is transform-only and
 * reduced-motion aware (static icon, label announces state politely).
 */

export interface SpinnerProps {
  /** Announced label (caller-localized), polite live region. */
  label: string;
  size?: 'sm' | 'md' | 'lg';
}

export function Spinner({ label, size = 'md' }: SpinnerProps): React.JSX.Element {
  return (
    <span role="status" aria-live="polite" className="lms-spinner">
      <Icon icon={Loader2} size={size} className="lms-spinner__glyph" />
      <span className="lms-sr-only">{label}</span>
    </span>
  );
}
