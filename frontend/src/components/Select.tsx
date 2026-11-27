import { useId } from 'react';
import { Icon, ChevronDown } from './icons';
import './select.css';

/**
 * Select (DESIGN_SYSTEM §7): styled native select with a down-chevron on the
 * end side, same label/height/error semantics as inputs. Options/text are
 * passed by callers (localized strings from resources); native popup keeps
 * keyboard behavior for free. Field-obligation marks mirror Input (QA6
 * campaign DR-72): `required` = red asterisk, `optionalMark` = muted chip.
 */

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  /** Visible label text (caller-localized). */
  label: string;
  options: SelectOption[];
  helper?: string;
  error?: string;
  /** Marks the field required: localized asterisk + sr-only note. */
  required?: boolean;
  /** Marks the field explicitly optional: a muted localized chip. */
  optionalMark?: string;
  /** Hidden accessible name for the required note (defaults to the label). */
  srLabel?: string;
}

export function Select({
  label,
  options,
  helper,
  error,
  required = false,
  optionalMark,
  srLabel,
  className,
  ...rest
}: SelectProps): React.JSX.Element {
  const autoId = useId();
  const selectId = rest.id ?? autoId;
  const messageId = `${selectId}-message`;
  const hasError = error !== undefined && error !== '';
  const showHelper = !hasError && helper !== undefined && helper !== '';

  return (
    <div className={['lms-field', className].filter(Boolean).join(' ')}>
      <label className="lms-input__label" htmlFor={selectId}>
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
      <div className="lms-select__control">
        <select
          {...rest}
          id={selectId}
          className={['lms-input lms-select', hasError ? 'lms-input--invalid' : null]
            .filter(Boolean)
            .join(' ')}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError || showHelper ? messageId : undefined}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon icon={ChevronDown} size="md" className="lms-select__chevron" />
      </div>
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
