import { describe, expect, it } from 'vitest';
import { parseAnalysisTerms, parseAnalysisTermsLoose, resolveSearchMode } from './analysis-terms';

describe('parseAnalysisTerms (strict « - » mirror of the server)', () => {
  it('keeps a plain name as ONE term', () => {
    expect(parseAnalysisTerms('CBC')).toEqual(['CBC']);
    expect(parseAnalysisTerms('  CBC  ')).toEqual(['CBC']);
    expect(parseAnalysisTerms('السكر التراكمي HbA1c')).toEqual(['السكر التراكمي HbA1c']);
  });

  it('splits on the spaced dash and drops empty tokens', () => {
    expect(parseAnalysisTerms('CBC - Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTerms('  cbc  -  urea  ')).toEqual(['cbc', 'urea']);
    expect(parseAnalysisTerms('CBC - - Urea')).toEqual(['CBC', 'Urea']);
    // Asymmetric spaces are NOT the separator (server-pinned rule): the text
    // stays one whole-string term.
    expect(parseAnalysisTerms('CBC -')).toEqual(['CBC -']);
    expect(parseAnalysisTerms('CBC -Urea')).toEqual(['CBC -Urea']);
  });

  it('never returns an empty list for non-empty text', () => {
    expect(parseAnalysisTerms('-')).toEqual(['-']);
    expect(parseAnalysisTerms(' - ')).toEqual([' - '.trim()]);
    expect(parseAnalysisTerms('')).toEqual([]);
    expect(parseAnalysisTerms(null)).toEqual([]);
    expect(parseAnalysisTerms(undefined)).toEqual([]);
  });
});

describe('parseAnalysisTermsLoose (any-dash mirror of the server)', () => {
  it('splits the tight dash too', () => {
    expect(parseAnalysisTermsLoose('cbc-urea')).toEqual(['cbc', 'urea']);
    expect(parseAnalysisTermsLoose('cbc- urea')).toEqual(['cbc', 'urea']);
    expect(parseAnalysisTermsLoose('CBC - Urea')).toEqual(['CBC', 'Urea']);
  });

  it('keeps dash-free text as one term', () => {
    expect(parseAnalysisTermsLoose('CBC')).toEqual(['CBC']);
    expect(parseAnalysisTermsLoose('Urea')).toEqual(['Urea']);
  });
});

describe('resolveSearchMode (the table-choice decision)', () => {
  it('single analysis → analyses table (multi=false)', () => {
    expect(resolveSearchMode('CBC')).toEqual({ terms: ['CBC'], multi: false });
    expect(resolveSearchMode('السكر التراكمي HbA1c')).toEqual({ terms: ['السكر التراكمي HbA1c'], multi: false });
  });

  it('spaced dash → visits table (multi=true)', () => {
    expect(resolveSearchMode('CBC - Urea')).toEqual({ terms: ['CBC', 'Urea'], multi: true });
    expect(resolveSearchMode('CBC - Urine - Karyotype')).toEqual({
      terms: ['CBC', 'Urine', 'Karyotype'],
      multi: true,
    });
  });

  it('tight dash NEVER flips the mode (a real dash-bearing name must not split)', () => {
    expect(resolveSearchMode('cbc-urea')).toEqual({ terms: ['cbc-urea'], multi: false });
    // The seeded real-name shape «م-06-قياس» stays a SINGLE analysis search:
    expect(resolveSearchMode('م-06-قياس')).toEqual({ terms: ['م-06-قياس'], multi: false });
    expect(resolveSearchMode('COVID-19')).toEqual({ terms: ['COVID-19'], multi: false });
  });

  it('hybrid spacing (CBC -Urea) is not the separator (strict, server-pinned rule)', () => {
    expect(resolveSearchMode('CBC -Urea')).toEqual({ terms: ['CBC -Urea'], multi: false });
  });

  it('a trailing/partial dash while typing never flips the mode (strict keeps the text whole)', () => {
    expect(resolveSearchMode('CBC -')).toEqual({ terms: ['CBC -'], multi: false });
    expect(resolveSearchMode('CBC-')).toEqual({ terms: ['CBC-'], multi: false });
    expect(resolveSearchMode('-')).toEqual({ terms: ['-'], multi: false });
  });

  it('empty/blank queries are single (the screen stays inactive anyway)', () => {
    expect(resolveSearchMode('')).toEqual({ terms: [], multi: false });
    expect(resolveSearchMode('   ')).toEqual({ terms: [], multi: false });
  });
});
