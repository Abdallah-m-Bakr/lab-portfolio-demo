import { useMemo } from 'react';
import { Icon, Calendar, X } from './icons';
import './date-range-field.css';

/**
 * DateRangeField (DESIGN_SYSTEM §7): two native date inputs (From/To) with a
 * localized layout order (RTL mirrors via logical flow), one quick preset
 * ("This month"), clears together, and a localized error for an invalid pair
 * (from > to). The from ≤ to rule mirrors SRS §1.4; the both-or-neither
 * request rule is enforced server-side (this field never fabricates dates).
 */

export interface DateRangeValue {
  /** `YYYY-MM-DD` native input value, empty string when unset. */
  from: string;
  /** `YYYY-MM-DD` native input value, empty string when unset. */
  to: string;
}

export interface DateRangeFieldProps {
  legend: string;
  fromLabel: string;
  toLabel: string;
  clearLabel: string;
  presetLabel: string;
  orderErrorText: string;
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  /** Enables the "This month" quick preset. */
  preset?: boolean;
}

function formatNative(date: Date): string {
  const year = date.getFullYear().toFixed(0).padStart(4, '0');
  const month = (date.getMonth() + 1).toFixed(0).padStart(2, '0');
  const day = date.getDate().toFixed(0).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function DateRangeField({
  legend,
  fromLabel,
  toLabel,
  clearLabel,
  presetLabel,
  orderErrorText,
  value,
  onChange,
  preset = true,
}: DateRangeFieldProps): React.JSX.Element {
  const bothSet = value.from !== '' && value.to !== '';
  const anySet = value.from !== '' || value.to !== '';
  const orderInvalid = bothSet && value.from > value.to;
  const messageId = 'lms-daterange-message';
  const presetValue = useMemo(() => {
    const now = new Date();
    return {
      from: formatNative(new Date(now.getFullYear(), now.getMonth(), 1)),
      to: formatNative(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    };
  }, []);

  return (
    <fieldset className="lms-daterange">
      <legend className="lms-input__label">{legend}</legend>
      <div className="lms-daterange__row">
        <label className="lms-daterange__field">
          <span className="lms-daterange__sub">{fromLabel}</span>
          <input
            type="date"
            className="lms-input"
            value={value.from}
            aria-describedby={anySet ? messageId : undefined}
            onChange={(event) => onChange({ ...value, from: event.target.value })}
          />
        </label>
        <span className="lms-daterange__dash" aria-hidden="true">
          –
        </span>
        <label className="lms-daterange__field">
          <span className="lms-daterange__sub">{toLabel}</span>
          <input
            type="date"
            className="lms-input"
            value={value.to}
            aria-describedby={anySet ? messageId : undefined}
            onChange={(event) => onChange({ ...value, to: event.target.value })}
          />
        </label>
        {preset ? (
          <button
            type="button"
            className="lms-btn lms-btn--outline lms-btn--sm"
            onClick={() => onChange(presetValue)}
          >
            <Icon icon={Calendar} size="sm" />
            {presetLabel}
          </button>
        ) : null}
        {anySet ? (
          <button
            type="button"
            className="lms-daterange__clear"
            aria-label={clearLabel}
            onClick={() => onChange({ from: '', to: '' })}
          >
            <Icon icon={X} size="sm" />
            {clearLabel}
          </button>
        ) : null}
      </div>
      <p
        id={messageId}
        className={orderInvalid ? 'lms-field__line lms-field__line--error' : 'lms-field__line'}
        aria-live="polite"
      >
        {orderInvalid ? orderErrorText : ''}
      </p>
    </fieldset>
  );
}
