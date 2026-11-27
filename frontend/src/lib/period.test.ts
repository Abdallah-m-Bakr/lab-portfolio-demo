import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectPresetKey,
  formatNativeDate,
  last7Range,
  thisMonthRange,
  thisYearRange,
  todayRange,
} from './period';
import i18n from '../i18n';
import { buildPeriodMetaLine } from './export-meta';

describe('period preset builders (local calendar)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('today window covers the current local day only', () => {
    vi.setSystemTime(new Date(2026, 9, 25, 23, 59, 59));
    expect(todayRange()).toEqual({ from: '2026-10-25', to: '2026-10-25' });
  });

  it('last7 window is today-6 .. today inclusive', () => {
    vi.setSystemTime(new Date(2026, 9, 25, 8, 0, 0));
    expect(last7Range()).toEqual({ from: '2026-10-19', to: '2026-10-25' });
  });

  it('last7 crosses month and year boundaries correctly', () => {
    vi.setSystemTime(new Date(2027, 0, 3, 8, 0, 0));
    expect(last7Range()).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('thisMonth spans the first..last local day', () => {
    vi.setSystemTime(new Date(2026, 1, 15, 8, 0, 0));
    expect(thisMonthRange()).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    vi.setSystemTime(new Date(2028, 1, 15, 8, 0, 0));
    expect(thisMonthRange()).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('thisYear spans Jan 1..Dec 31', () => {
    vi.setSystemTime(new Date(2026, 9, 25, 8, 0, 0));
    expect(thisYearRange()).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('formatNativeDate zero-pads month and day', () => {
    expect(formatNativeDate(new Date(2026, 2, 5))).toBe('2026-03-05');
  });
});

describe('detectPresetKey', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('detects each preset window exactly', () => {
    vi.setSystemTime(new Date(2026, 9, 25, 8, 0, 0));
    expect(detectPresetKey(todayRange())).toBe('today');
    expect(detectPresetKey(last7Range())).toBe('last7');
    expect(detectPresetKey(thisMonthRange())).toBe('thisMonth');
    expect(detectPresetKey(thisYearRange())).toBe('thisYear');
  });

  it('rejects a custom pair, an empty range, and a stale preset', () => {
    vi.setSystemTime(new Date(2026, 9, 25, 8, 0, 0));
    // Not a preset window (the whole of October 2026 IS thisMonth, so pick
    // a mid-month pair that no preset produces).
    expect(detectPresetKey({ from: '2026-10-05', to: '2026-10-20' })).toBeNull();
    expect(detectPresetKey({ from: '', to: '' })).toBeNull();
    // "today" evaluated against the NEXT day no longer matches.
    expect(
      detectPresetKey({ from: '2026-10-25', to: '2026-10-25' }, new Date(2026, 9, 26, 8, 0, 0)),
    ).toBeNull();
  });
});

describe('buildPeriodMetaLine', () => {
  afterEach(() => {
    vi.useRealTimers();
    void i18n.changeLanguage('ar');
  });

  it('names a preset with its real dates (Arabic)', async () => {
    await i18n.changeLanguage('ar');
    vi.setSystemTime(new Date(2026, 9, 25, 8, 0, 0));
    const line = buildPeriodMetaLine({ range: last7Range(), language: 'ar', t: i18n.t.bind(i18n) });
    expect(line).toContain('آخر 7 أيام');
    // ar-EG formats day-first with Latin digits (DR-16 / §4); Intl inserts
    // RTL marks between the numeric groups — strip them before matching.
    const plain = line.replace(/\u200f/g, '');
    expect(plain).toContain('19/10/2026');
    expect(plain).toContain('25/10/2026');
  });

  it('uses the applied-range wording for a custom pair', async () => {
    await i18n.changeLanguage('ar');
    const line = buildPeriodMetaLine({
      range: { from: '2026-10-05', to: '2026-10-20' },
      language: 'ar',
      t: i18n.t.bind(i18n),
    });
    expect(line).toContain('الفترة المُطبَّقة');
    const plain = line.replace(/\u200f/g, '');
    expect(plain).toContain('05/10/2026');
    expect(plain).toContain('20/10/2026');
  });

  it('falls back to the all-dates wording when nothing is filtered', async () => {
    await i18n.changeLanguage('en');
    const line = buildPeriodMetaLine({ range: { from: '', to: '' }, language: 'en', t: i18n.t.bind(i18n) });
    expect(line).toBe('Applied period: all dates');
  });
});
