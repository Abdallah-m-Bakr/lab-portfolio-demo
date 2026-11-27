/**
 * Export title/meta helpers (export wave): one place decides how an export
 * document names its period — preset windows get the preset's own wording
 * plus the actual dates, a custom pair is named by its dates, and no filter
 * is named "all dates" (never an invented period). Shared by the Visits page
 * and every Reports view so the wording cannot drift between them.
 */

import type { TFunction } from 'i18next';
import type { DateRangeValue } from '../components/DateRangeField';
import type { FormatLanguage } from './money';
import { formatDateTime } from './date';
import { detectPresetKey, formatNativeDay, type PresetKey } from './period';

const PRESET_LABEL_KEYS: Record<PresetKey, string> = {
  today: 'dateRange.presetToday',
  last7: 'dateRange.presetLast7',
  thisMonth: 'dateRange.presetThisMonth',
  thisYear: 'dateRange.presetThisYear',
};

export interface PeriodMetaInput {
  range: DateRangeValue;
  language: FormatLanguage;
  t: TFunction;
}

/**
 * The applied-period line for an export header: the preset's name + real
 * dates when the range exactly matches a preset, otherwise the explicit
 * from/to pair — or the honest all-dates line when nothing is filtered.
 */
export function buildPeriodMetaLine({ range, language, t }: PeriodMetaInput): string {
  const preset = detectPresetKey(range);
  if (preset !== null) {
    return t('exportDoc.presetPeriod', {
      preset: t(PRESET_LABEL_KEYS[preset]),
      from: formatNativeDay(range.from, language),
      to: formatNativeDay(range.to, language),
    });
  }
  if (range.from !== '' && range.to !== '') {
    return t('dateRange.appliedRange', {
      from: formatNativeDay(range.from, language),
      to: formatNativeDay(range.to, language),
    });
  }
  return t('dateRange.appliedAllTime');
}

/** Point-in-time generation stamp (a snapshot must say when it was taken). */
export function buildGeneratedLine(language: FormatLanguage, t: TFunction): string {
  return t('exportDoc.generatedAt', { at: formatDateTime(new Date(), language) });
}

/** Row-count line (the paper's proof of completeness vs the paginated screen). */
export function buildRowsLine(count: number, t: TFunction): string {
  return t('exportDoc.rowsCount', { count });
}
