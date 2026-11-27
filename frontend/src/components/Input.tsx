import { useId } from 'react';
import './input.css';

/**
 * Input / text control (DESIGN_SYSTEM §7): label above (14px/500), optional
 * helper / error line under (12px), 36px height, radius 8px, focus ring
 * 2px `--color-focus` with 2px offset (never removed for keyboard users),
 * invalid state = `--color-error` border + localized error text. Label is
 * always wired to the input via `htmlFor`/id; errors are announced politely.
 *
 * Field-obligation marks (QA6 campaign): `required` renders the localized red
 * asterisk; `optionalMark` renders a muted «اختياري» chip — every form shows
 * the truth about its fields consistently (DR-72).
 */

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Visible label text (caller-localized via resources). */
  label: string;
  /** Optional helper line under the control. */
  helper?: string;
  /** Error line (replaces helper when set) — announced with aria-live polite. */
  error?: string;
  /** Marks the field required: localized asterisk + sr-only note. */
  required?: boolean;
  /** Marks the field explicitly optional: a muted localized chip. */
  optionalMark?: string;
  /** Hidden accessible name if the visible label needs one too. */
  srLabel?: string;
  hideLabel?: boolean;
}

function labelClasses(hideLabel: boolean | undefined): string {
  return hideLabel ? 'lms-input__label lms-input__label--hidden' : 'lms-input__label';
}

export function Input({
  label,
  helper,
  error,
  required = false,
  optionalMark,
  srLabel,
  hideLabel = false,
  className,
  ...rest
}: InputProps): React.JSX.Element {
  const autoId = useId();
  const inputId = rest.id ?? autoId;
  const messageId = `${inputId}-message`;
  const hasError = error !== undefined && error !== '';
  const showHelper = !hasError && helper !== undefined && helper !== '';

  return (
    <div className={['lms-field', className].filter(Boolean).join(' ')}>
      <label className={labelClasses(hideLabel)} htmlFor={inputId}>
        {label}
        {required ? (
          <>
            {' '}
            <span className="lms-input__required" aria-hidden="true">
              *
            </span>
            <span className="lms-sr-only">({srLabel ?? label})</span>
          </>
        ) : null}
        {!required && optionalMark !== undefined && optionalMark !== '' ? (
          <>
            {' '}
            <span className="lms-input__optional" aria-hidden="true">
              {optionalMark}
            </span>
          </>
        ) : null}
      </label>
      <input
        {...rest}
        id={inputId}
        className={['lms-input', hasError ? 'lms-input--invalid' : null].filter(Boolean).join(' ')}
        aria-invalid={hasError || undefined}
        aria-describedby={hasError || showHelper ? messageId : undefined}
      />
      <p
        id={messageId}
        className={hasError ? 'lms-field__line lms-field__line--error' : 'lms-field__line'}
        aria-live="polite"
      >
        {hasError ? error : helper}
      </p>
    </div>
  );
}
