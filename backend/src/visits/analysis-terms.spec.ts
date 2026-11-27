/* parseAnalysisTerms unit rules (multi-analysis search extension):
 * - one term keeps the EXACT previous contains semantics (whole trimmed text,
 *   multi-word names intact);
 * - their « - » separator splits into N terms (the AND semantics live in the
 *   repository where-clause — these tests pin the parse);
 * - separator families that must NEVER split: names with an UNSPACED dash
 *   («تحليل فوق (i-1)», «CBC-diff») keep the whole text; redundant separators
 *   and empties collapse; a separator-only string stays the one term.
 *
 * parseAnalysisTermsLoose (the repository's zero-hit retry) splits on ANY
 * dash — spaces optional (`cbc-urine` → `CBC` semantics) — so a name typed
 * with the tight convention still finds its rows. */
import { parseAnalysisTerms, parseAnalysisTermsLoose } from './analysis-terms';

describe('parseAnalysisTerms (multi-analysis separator parse)', () => {
  it('empty/absent input yields no terms (unfiltered endpoint contract)', () => {
    expect(parseAnalysisTerms(undefined)).toEqual([]);
    expect(parseAnalysisTerms(null)).toEqual([]);
    expect(parseAnalysisTerms('')).toEqual([]);
    expect(parseAnalysisTerms('   ')).toEqual([]);
  });

  it('a single term keeps the whole trimmed text (multi-word names intact)', () => {
    expect(parseAnalysisTerms('CBC')).toEqual(['CBC']);
    expect(parseAnalysisTerms('  CBC ')).toEqual(['CBC']);
    expect(parseAnalysisTerms('Complete Blood Count')).toEqual(['Complete Blood Count']);
    expect(parseAnalysisTerms('تحليل البول')).toEqual(['تحليل البول']);
  });

  it('« - » splits multiple analyses, trimming each term', () => {
    expect(parseAnalysisTerms('CBC - Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTerms('Karyotype - CBC - Wes')).toEqual(['Karyotype', 'CBC', 'Wes']);
    expect(parseAnalysisTerms('  CBC   -   تحليل البول  ')).toEqual(['CBC', 'تحليل البول']);
    expect(parseAnalysisTerms('CBC -Urea')).toEqual(['CBC -Urea']); // asymmetric spaces ≠ separator
  });

  it('unspaced-dash names NEVER split (real seeded name shape «(i-1)»)', () => {
    expect(parseAnalysisTerms('تحليل فوق (i-1)')).toEqual(['تحليل فوق (i-1)']);
    expect(parseAnalysisTerms('CBC-diff')).toEqual(['CBC-diff']);
  });

  it('doubled separators and empties collapse to the non-empty terms', () => {
    expect(parseAnalysisTerms('CBC - - - Urea')).toEqual(['CBC', 'Urea']);
  });

  it('degenerate edge input passes through verbatim as ONE contains term (never unfiltered)', () => {
    expect(parseAnalysisTerms(' - ')).toEqual(['-']); // trimmed whole text, still a filtered no-hit probe
    expect(parseAnalysisTerms(' - CBC - ')).toEqual(['- CBC -']); // trimmed-edge separators are not separators
  });

  it('dash-only tokens from doubled separators never become search terms', () => {
    expect(parseAnalysisTerms('CBC - - Urea')).toEqual(['CBC', 'Urea']); // no lone "-" / "- Urea" term
  });

  it('parsing is re-entrant (no regex lastIndex carry-over between calls)', () => {
    expect(parseAnalysisTerms('CBC - Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTerms('Wes')).toEqual(['Wes']); // a second call right after a split
    expect(parseAnalysisTerms('Ems - Wes')).toEqual(['Ems', 'Wes']);
  });
});

describe('parseAnalysisTermsLoose (ANY dash, spaces optional — zero-hit retry parse)', () => {
  it('empty/absent input yields no terms (same endpoint contract)', () => {
    expect(parseAnalysisTermsLoose(undefined)).toEqual([]);
    expect(parseAnalysisTermsLoose(null)).toEqual([]);
    expect(parseAnalysisTermsLoose('')).toEqual([]);
    expect(parseAnalysisTermsLoose('   ')).toEqual([]);
  });

  it('the tight convention splits (`cbc-urine` → `CBC` + `Urea` semantics)', () => {
    expect(parseAnalysisTermsLoose('cbc-urine')).toEqual(['cbc', 'urine']);
    expect(parseAnalysisTermsLoose('  CBC-Urea ')).toEqual(['CBC', 'Urea']);
  });

  it('spaced dash splits identically to the strict parse (canonical form)', () => {
    expect(parseAnalysisTermsLoose('CBC - Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTermsLoose('CBC   -   Urea')).toEqual(['CBC', 'Urea']);
  });

  it('hybrid spacing also splits (`CBC- Urea`, `CBC -Urea`)', () => {
    expect(parseAnalysisTermsLoose('CBC- Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTermsLoose('CBC -Urea')).toEqual(['CBC', 'Urea']);
  });

  it('multi-word names with NO dash stay one term (multi-word names intact)', () => {
    expect(parseAnalysisTermsLoose('Complete Blood Count')).toEqual(['Complete Blood Count']);
  });

  it('doubled/redundant separators and empties collapse; dash-only tokens drop', () => {
    expect(parseAnalysisTermsLoose('CBC - - - Urea')).toEqual(['CBC', 'Urea']);
    expect(parseAnalysisTermsLoose('CBC - - Urea')).toEqual(['CBC', 'Urea']);
  });

  it('degenerate edge input passes through verbatim as ONE contains term', () => {
    expect(parseAnalysisTermsLoose(' - ')).toEqual(['-']);
    expect(parseAnalysisTermsLoose(' -- ')).toEqual(['--']);
  });

  it('re-entrant (no regex lastIndex carry-over between calls)', () => {
    expect(parseAnalysisTermsLoose('cbc-urine')).toEqual(['cbc', 'urine']);
    expect(parseAnalysisTermsLoose('Wes')).toEqual(['Wes']);
    expect(parseAnalysisTermsLoose('Ems-Wes')).toEqual(['Ems', 'Wes']);
  });

  it('the documented loose-split limitation: a stored dash-bearing name typed TIGHTLY can only be found via the whole-string escape (strict spaced hit is returned first in production order)', () => {
    // Pinned intent: `COVID-19` typed TIGHTLY splits loose — the repository
    // only reaches this parse after the strict form matched zero visits.
    expect(parseAnalysisTermsLoose('COVID-19')).toEqual(['COVID', '19']);
  });
});
