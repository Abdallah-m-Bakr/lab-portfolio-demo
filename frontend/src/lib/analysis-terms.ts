/**
 * Multi-analysis search parsing (frontend mirror of the server's
 * `backend/src/visits/analysis-terms.ts`): the operator's free-text query may
 * name SEVERAL analyses — the documented separator is « - » (a dash surrounded
 * by whitespace on BOTH sides).
 *
 * The PARSED SHAPE decides which table renders on the search screen:
 * - ONE term → the dedicated analyses (line-item) table, unchanged;
 * - N>1 terms → the EXISTING visits table (one row per visit holding ALL the
 *   terms) — the same promise the search hint makes. The decision must match
 *   the server's parse exactly, so both sides share the same strict rules.
 *
 * Separator safety (why the TIGHT dash never flips the mode): real names in
 * this system legitimately carry UNSPACED dashes (the seeded suite names like
 * «م-06-قياس» — and any future «COVID-19»-style name), so promoting a tight
 * dash to the multi mode would SPLIT a real single analysis name and present
 * it through the wrong table — exactly the failure the operator brief
 * forbids. The tight-dash text (`cbc-urea`) keeps its documented recovery:
 * the server's zero-hit loose retry finds the rows (same AND semantics) in
 * the line-item presentation.
 */

/** The documented multi-analysis separator: a dash with whitespace on both sides.
 * Deliberately NON-global: a global regex would carry `lastIndex` across
 * `test()` calls and silently misparse every second query. */
export const MULTI_ANALYSIS_SEPARATOR = /\s+-\s+/;

/** The tolerant separator: ANY dash with optional surrounding whitespace
 * (`cbc-urea`, `cbc - urea`, `cbc- urea`). NON-global for the same reason. */
export const LOOSE_DASH_SEPARATOR = /\s*-\s*/;

function splitTerms(rawName: string, separator: RegExp): string[] {
  const trimmed = rawName.trim();
  const terms = trimmed
    .split(separator)
    .map((term) => term.trim().replace(/^-+\s*/, '').trim())
    .filter((term) => term.length > 0 && !/^-+$/.test(term));
  return terms.length === 0 ? [trimmed] : terms;
}

/**
 * Strict « - » parse (the server's `parseAnalysisTerms`): no separator → ONE
 * term; separator → every non-empty trimmed term; separator-only text keeps
 * the whole string as one term.
 */
export function parseAnalysisTerms(rawName: string | null | undefined): string[] {
  if (rawName === null || rawName === undefined) {
    return [];
  }
  const trimmed = rawName.trim();
  if (trimmed === '') {
    return [];
  }
  if (!MULTI_ANALYSIS_SEPARATOR.test(trimmed)) {
    return [trimmed];
  }
  return splitTerms(trimmed, MULTI_ANALYSIS_SEPARATOR);
}

/** Tolerant ANY-dash parse (the server's `parseAnalysisTermsLoose`). */
export function parseAnalysisTermsLoose(rawName: string | null | undefined): string[] {
  if (rawName === null || rawName === undefined) {
    return [];
  }
  const trimmed = rawName.trim();
  if (trimmed === '') {
    return [];
  }
  return splitTerms(trimmed, LOOSE_DASH_SEPARATOR);
}

/**
 * Search-screen mode resolution: `multi` renders the EXISTING visits table
 * (one row per visit holding ALL terms); single keeps the analyses table.
 * ONLY the strict « - » (spaced) parse can promote a query to multi — a
 * tight-dashed text stays in single mode so a real dash-bearing name is
 * never split into a fake multi-search.
 */
export function resolveSearchMode(rawName: string | null | undefined): { terms: string[]; multi: boolean } {
  const strict = parseAnalysisTerms(rawName);
  return { terms: strict, multi: strict.length > 1 };
}
