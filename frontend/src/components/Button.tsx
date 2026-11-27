import { Icon, Loader2 } from './icons';
import './button.css';

/**
 * Button (DESIGN_SYSTEM §7): variants primary/secondary/outline/danger/ghost,
 * sizes sm 32 / md 36 / lg 40, radius 8px. `loading` swaps the children for an
 * inline spinner + accessible "working" label (no text-swap jump: the button
 * keeps its width via a reserved min-width) and disables the button. All state
 * colors/enforced come from semantic tokens only (NFR-UI-001).
 */

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Inline loading state (spinner, disabled). */
  loading?: boolean;
  /** Accessible label for the loading state (caller-localized). */
  loadingLabel?: string;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'lms-btn--primary',
  secondary: 'lms-btn--secondary',
  outline: 'lms-btn--outline',
  danger: 'lms-btn--danger',
  ghost: 'lms-btn--ghost',
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'lms-btn--sm',
  md: 'lms-btn--md',
  lg: 'lms-btn--lg',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingLabel,
  children,
  className,
  type = 'button',
  disabled,
  ...rest
}: ButtonProps): React.JSX.Element {
  const classes = ['lms-btn', VARIANT_CLASS[variant], SIZE_CLASS[size]];
  if (loading) {
    classes.push('lms-btn--loading');
  }
  if (className !== undefined) {
    classes.push(className);
  }
  return (
    <button type={type} className={classes.join(' ')} disabled={disabled === true || loading} {...rest}>
      {loading ? (
        <>
          <Icon icon={Loader2} size="sm" className="lms-btn__spinner" />
          <span>{loadingLabel}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
