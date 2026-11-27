import { localDayBounds, parseInstantStrict, resolveDateRange } from './datetime';

describe('resolveDateRange (SRS §1.4 / DR-08)', () => {
  it('no bounds at all → filter absent (never a silent empty result)', () => {
    expect(resolveDateRange()).toEqual({ ok: true, range: undefined });
    expect(resolveDateRange(null, null)).toEqual({ ok: true, range: undefined });
    expect(resolveDateRange('', '   ')).toEqual({ ok: true, range: undefined });
  });

  it('exactly one bound is rejected (both-or-neither)', () => {
    expect(resolveDateRange('2026-03-01T00:00:00.000Z', null)).toMatchObject({
      ok: false,
      code: 'DATE_RANGE_INCOMPLETE',
    });
    expect(resolveDateRange(null, '2026-03-31T23:59:59.999Z')).toMatchObject({
      ok: false,
      code: 'DATE_RANGE_INCOMPLETE',
    });
  });

  it('from > to is rejected', () => {
    expect(resolveDateRange('2026-03-31T00:00:00.000Z', '2026-03-01T00:00:00.000Z')).toMatchObject({
      ok: false,
      code: 'DATE_RANGE_ORDER',
    });
  });

  it('equal bounds are allowed (single-instant range)', () => {
    const result = resolveDateRange('2026-03-05T10:00:00.000Z', '2026-03-05T10:00:00.000Z');
    expect(result.ok).toBe(true);
    if (result.ok && result.range) {
      expect(result.range.from.getTime()).toBe(result.range.to.getTime());
    }
  });

  it('accepts absolute ISO-8601 instants with offsets (local→UTC semantics honored)', () => {
    // Local midnight in UTC+02:00 is 22:00:00Z of the previous UTC day.
    const result = resolveDateRange('2026-03-01T00:00:00.000+02:00', '2026-03-01T23:59:59.999+02:00');
    expect(result.ok).toBe(true);
    if (result.ok && result.range) {
      expect(result.range.from.toISOString()).toBe('2026-02-28T22:00:00.000Z');
      expect(result.range.to.toISOString()).toBe('2026-03-01T21:59:59.999Z');
    }
  });

  it('rejects non-instant and garbage inputs (no silent reinterpretation)', () => {
    const invalidInputs = [
      '2026-03-01', // date-only is not an instant
      'March 5 2026',
      'not-a-date',
      '2026-13-01T00:00:00.000Z', // month 13
      '2026-03-01T10:60:00.000Z', // minute 60
      '2026-03-01T10:00:00.000', // missing timezone
      '1700000000000', // epoch millis string
    ] as const;
    for (const invalid of invalidInputs) {
      expect(parseInstantStrict(invalid)).toBeNull();
      expect(resolveDateRange(invalid, invalid)).toMatchObject({
        ok: false,
        code: 'DATE_RANGE_INVALID_INSTANT',
      });
    }
  });

  it('valid microsecond instant parses and preserves its value', () => {
    const instant = parseInstantStrict('2026-03-01T00:00:00.000123Z');
    expect(instant).not.toBeNull();
    // JS Date keeps millisecond precision: microseconds truncate to .000 ms
    expect(instant?.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });
});

describe('localDayBounds (SRS §1.4: [startOfDay, endOfDay] local instants)', () => {
  it('builds the inclusive local-day bounds', () => {
    const bounds = localDayBounds('2026-03-01');
    expect(bounds).not.toBeNull();
    if (bounds) {
      expect(bounds.start.getTime()).toBe(new Date(2026, 2, 1, 0, 0, 0, 0).getTime());
      expect(bounds.end.getTime()).toBe(new Date(2026, 2, 1, 23, 59, 59, 999).getTime());
      expect(bounds.endExclusive.getTime()).toBe(new Date(2026, 2, 2, 0, 0, 0, 0).getTime());
      // Inclusive semantics equivalence: [start … endExclusive) covers the day.
      expect(bounds.endExclusive.getTime() - bounds.end.getTime()).toBe(1);
      expect(bounds.start.getTime()).toBeLessThan(bounds.end.getTime());
    }
  });

  it('rejects rollover dates and malformed strings (adversarial)', () => {
    expect(localDayBounds('2026-02-30')).toBeNull(); // nonexistent date, no silent shift
    expect(localDayBounds('2026-13-01')).toBeNull();
    expect(localDayBounds('2026-3-1')).toBeNull(); // not zero-padded
    expect(localDayBounds('20260301')).toBeNull();
    expect(localDayBounds('today')).toBeNull();
  });
});
