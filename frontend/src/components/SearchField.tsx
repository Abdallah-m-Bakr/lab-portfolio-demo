import { Icon, Search, X } from './icons';
import './search-field.css';

/**
 * SearchField (DESIGN_SYSTEM §7): Input + search icon on the start side,
 * clear button on the end side (appears only when text is present), Enter
 * submits. Remote consumers debounce via `useDebouncedValue` (lib/hooks).
 * Fully RTL/LTR mirrored through logical properties.
 */

export interface SearchFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Visible label text (caller-localized). */
  label: string;
  /** Live value (controlled). */
  value: string;
  onValueChange: (nextValue: string) => void;
  /** Enter-key submission handler. */
  onSubmit?: () => void;
  /** Clears the field (end-side button). */
  onClear: () => void;
  /** Localized accessible label for the clear button. */
  clearLabel: string;
}

export function SearchField({
  label,
  value,
  onValueChange,
  onSubmit,
  onClear,
  clearLabel,
  ...rest
}: SearchFieldProps): React.JSX.Element {
  const hasText = value !== '';
  return (
    <div className="lms-search">
      <label className="lms-input__label" htmlFor={rest.id ?? 'lms-search-input'}>
        {label}
      </label>
      <div className="lms-search__control">
        <Icon icon={Search} size="md" className="lms-search__icon" />
        <input
          {...rest}
          id={rest.id ?? 'lms-search-input'}
          type="search"
          className="lms-input lms-search__input"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && onSubmit !== undefined) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
        {hasText ? (
          <button type="button" className="lms-search__clear" aria-label={clearLabel} onClick={onClear}>
            <Icon icon={X} size="sm" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
