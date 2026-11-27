import { useState } from 'react';
import { Icon, Calendar } from './icons';
import type { DateRangeValue } from './DateRangeField';
import { last7Range, thisMonthRange, thisYearRange, todayRange } from '../lib/period';
import './period-picker.css';

/**
 * PeriodPicker (wave FR-UX-001, unified per completion DR-70): ONE date-filter
 * component for the whole system. One-tap quick periods, plus an explicit
 * «تاريخ مخصص» chip whose from/to inputs DO NOT EXIST in the DOM until the
 * chip is chosen (entering custom never carries a stale preset window).
 * Presets write their ready range directly. A «مسح الفلتر» affordance appears
 * as soon as ANY filter is selected (preset or custom) and resets to the
 * unfiltered (all-time) query; it does not exist while no filter is set.
 *
 * Export wave: the revealed custom inputs carry VISIBLE labels («تاريخ
 * البداية» / «تاريخ النهاية») above each field. The accessible name keeps
 * the legacy from/to wording as a suffix («تاريخ البداية (من تاريخ)») so
 * label-in-name holds AND existing getByLabel('من تاريخ') lookups survive.
 *
 * Backward-compatible: the custom-mode props stay optional — callers that pass
 * only the four preset labels get the presets-only behavior.
 */

export interface PeriodPickerProps {
  /** Localized labels for the preset chips ("اليوم", "آخر 7 أيام"…). */
  labels: {
    today: string;
    last7: string;
    thisMonth: string;
    thisYear: string;
    /** When present, the «تاريخ مخصص» chip + revealed date inputs activate. */
    custom?: string;
  };
  ariaLabel: string;
  /** Localized labels for the custom-mode date inputs (required with `labels.custom`). */
  fromLabel?: string;
  toLabel?: string;
  /** Visible label above the custom-mode from input («تاريخ البداية»). */
  startLabel?: string;
  /** Visible label above the custom-mode to input («تاريخ النهاية»). */
  endLabel?: string;
  /** Label for the clear affordance shown once a filter is selected (DR-70). */
  clearLabel?: string;
  /** Localized from>to message; rendered inside the revealed fields. */
  orderError?: string;
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
}

/**
 * Accessible name for a custom-mode date input: the visible label FIRST
 * (label-in-name), with the legacy from/to wording kept as a suffix so
 * existing `getByLabel('من تاريخ')`-style lookups keep matching.
 */
function composeFieldLabel(
  visible: string | undefined,
  legacy: string | undefined,
  fallback: string | undefined,
): string {
  if (visible !== undefined && legacy !== undefined) {
    return `${visible} (${legacy})`;
  }
  return visible ?? legacy ?? fallback ?? '';
}

export function PeriodPicker({
  labels,
  ariaLabel,
  fromLabel,
  toLabel,
  startLabel,
  endLabel,
  clearLabel,
  orderError,
  value,
  onChange,
}: PeriodPickerProps): React.JSX.Element {
  // The preset windows are recomputed EVERY render from the CURRENT clock:
  // a picker left mounted across midnight must not keep firing yesterday's
  // window under the «اليوم»/«آخر 7 أيام» chips (the old per-mount memo froze
  // the ranges until a full remount — a stale «today» silently filtered
  // yesterday and the results honestly came back empty). The computation is
  // four small date derivations per render — cheaper than any staleness risk.
  const now = new Date();
  const presets: Array<{ key: string; label: string; range: DateRangeValue }> = [
    { key: 'today', label: labels.today, range: todayRange(now) },
    { key: 'last7', label: labels.last7, range: last7Range(now) },
    { key: 'thisMonth', label: labels.thisMonth, range: thisMonthRange(now) },
    { key: 'thisYear', label: labels.thisYear, range: thisYearRange(now) },
  ];

  const isActive = (range: DateRangeValue): boolean => value.from === range.from && value.to === range.to;
  const filterSelected = value.from !== '' || value.to !== '';

  // Start in custom mode ONLY when the incoming value is a non-preset window
  // (a page restored with a custom range); empty or preset values start in the
  // presets mode where no custom fields exist in the DOM at all.
  const [customMode, setCustomMode] = useState<boolean>(() => {
    if (value.from === '' && value.to === '') {
      return false;
    }
    return !presets.some((preset) => preset.range.from === value.from && preset.range.to === value.to);
  });

  const customActive = labels.custom !== undefined && customMode;

  const selectPreset = (range: DateRangeValue): void => {
    setCustomMode(false);
    onChange(range);
  };

  const enterCustom = (): void => {
    if (customMode) {
      return;
    }
    setCustomMode(true);
    // Entering custom mode starts from NO window: the operator sets the pair
    // (both bounds) before anything goes to the server — no half-pairs, no
    // leftover preset range.
    onChange({ from: '', to: '' });
  };

  const clearFilter = (): void => {
    setCustomMode(false);
    onChange({ from: '', to: '' });
  };

  return (
    <div className="lms-period-picker" role="group" aria-label={ariaLabel}>
      <Icon icon={Calendar} size="sm" aria-hidden="true" className="lms-period-picker__icon" />
      {presets.map((preset) => (
        <button
          key={preset.key}
          type="button"
          className={
            !customActive && isActive(preset.range)
              ? 'lms-period-picker__chip lms-period-picker__chip--active'
              : 'lms-period-picker__chip'
          }
          aria-pressed={!customActive && isActive(preset.range)}
          onClick={() => selectPreset(preset.range)}
        >
          {preset.label}
        </button>
      ))}
      {labels.custom !== undefined ? (
        <button
          type="button"
          className={
            customActive
              ? 'lms-period-picker__chip lms-period-picker__chip--active'
              : 'lms-period-picker__chip'
          }
          aria-pressed={customActive}
          onClick={enterCustom}
        >
          {labels.custom}
        </button>
      ) : null}
      {/* DR-70: the clear affordance exists ONLY once a filter is selected —
       * any preset or custom window can be reset to the all-time query. */}
      {filterSelected ? (
        <button
          type="button"
          className="lms-period-picker__chip lms-period-picker__chip--clear"
          onClick={clearFilter}
        >
          {clearLabel ?? labels.today}
        </button>
      ) : null}
      {customActive ? (
        <div className="lms-period-picker__custom">
          <div className="lms-period-picker__field">
            {startLabel !== undefined ? (
              <span className="lms-period-picker__field-label" aria-hidden="true">
                {startLabel}
              </span>
            ) : null}
            <input
              type="date"
              className="lms-period-picker__date"
              aria-label={composeFieldLabel(startLabel, fromLabel, labels.custom)}
              value={value.from}
              onChange={(event) => onChange({ from: event.target.value, to: value.to })}
            />
          </div>
          <div className="lms-period-picker__field">
            {endLabel !== undefined ? (
              <span className="lms-period-picker__field-label" aria-hidden="true">
                {endLabel}
              </span>
            ) : null}
            <input
              type="date"
              className="lms-period-picker__date"
              aria-label={composeFieldLabel(endLabel, toLabel, labels.custom)}
              value={value.to}
              onChange={(event) => onChange({ from: value.from, to: event.target.value })}
            />
          </div>
          {orderError !== undefined && orderError !== '' ? (
            <p className="lms-period-picker__error" role="alert">
              {orderError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
