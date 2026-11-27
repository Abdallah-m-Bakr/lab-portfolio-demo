/**
 * Multi-analysis search parsing (FR-SEARCH-002 extension): the operator's
 * free-text analyses query may name SEVERAL analyses in one search — the
 * word/phrase separator is « - » (a dash surrounded by whitespace). One
 * separator string keeps the single-term contains behavior EXACTLY as before;
 * N-terms mean "the visit must contain ALL of them together" (AND), so the
 * rows must never come from a visit holding only some of the names.
 *
 * Separator-safety was verified against the operator's real data (2026-10-28):
 * NO stored analysis name contains a dash at all, so the convention never
 * breaks an existing name. A name typed with the separator but matching no
 * visit degrades to the honest whole-string contains probe (the
 * repository-level fallback) — never fabricating matches.
 *
 * Tolerant TIGHT-dash variant (2026-10-28 operator note): the natural typing
 * convention writes the dash WITHOUT spaces (`cbc-urine`), which the strict
 * read keeps as one contains term (its documented pass-through). That text
 * legitimately matches nothing, so the repository may retry ONCE with the
 * loose dash-split terms (same AND semantics). The loose split can break a
 * name that literally contains a dash (`COVID-19` → `COVID`,`19`) — that is
 * exactly why the retry is SECOND in line: the strict spaced hit is returned
 * first and the loose attempt runs only on zero results, with the
 * whole-string probe still last.
 */

/** The documented multi-analysis separator: a dash with whitespace on both sides.
 * Deliberately NON-global: a global regex would carry `lastIndex` across
 * `test()` calls and silently misparse every second query. */
export const MULTI_ANALYSIS_SEPARATOR = /\s+-\s+/;

/** The tolerant separator: ANY dash with optional surrounding whitespace
 * (`cbc-urine`, `cbc - urine`, `cbc- urine`). NON-global for the same reason. */
export const LOOSE_DASH_SEPARATOR = /\s*-\s*/;

/** Shared parse shape: split, clean, never return an empty list once text exists. */
function splitTerms(rawName: string, separator: RegExp): string[] {
  const trimmed = rawName.trim();
  const terms = trimmed
    .split(separator)
    .map((term) => term.trim().replace(/^-+\s*/, '').trim())
    .filter((term) => term.length > 0 && !/^-+$/.test(term));
  return terms.length === 0 ? [trimmed] : terms;
}

/**
 * Parses the raw analyses-query text into the term list (the STRICT « - »
 * convention):
 * - `null`/`''`/whitespace → no terms (unfiltered endpoint contract);
 * - no separator → ONE term (whole trimmed text preserves multi-word names);
 * - with separator → every non-empty trimmed term, dropping empties produced
 *   by doubled/redundant separators (`CBC - - Urea` → `CBC - Urea` semantics);
 * - a separator-only string keeps the whole text as the one term (a contains
 *   probe that legitimately matches nothing — never a silent empty parse).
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

/**
 * Parses the same text with the TOLERANT rule (ANY dash, spaces optional):
 * used by the repository only as a zero-hit second attempt — it is never
 * allowed to override a strict-spaced hit.
 */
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

