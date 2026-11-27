/**
 * Derived query utilities shared by the list/filter endpoints (SRS §1.4):
 * - date-range pairs are both-or-neither, strict absolute instants, `from ≤ to`;
 *   any violation is a typed domain error (never a silent empty result);
 * - the upper bound is converted to the repositories' exclusive form with the
 *   microsecond-correct rule from `common/datetime` (`upperBoundToExclusive`);
 * - path IDs are strictly digit strings parsed to BigInt (invalid → the
 *   addressed resource does not exist → 404 envelope).
 */

import { DomainRuleError } from '../../domain/errors';
import { upperBoundToExclusive } from '../datetime';
import { parseInstantStrict } from '../datetime';

export interface ResolvedRange {
  from?: Date;
  /** Exclusive upper bound for the repositories' `*ToExclusive` parameters. */
  toExclusive?: Date;
}

/**
 * Validates and normalizes an optional date-range pair from query strings.
 * Missing pair → no filter; incomplete pair / invalid instant / reversed order
 * → typed `DATE_RANGE_*` errors (envelope 422 via the error-code registry).
 */
export function resolveRangePair(from?: string | null, to?: string | null): ResolvedRange {
  const hasFrom = from !== undefined && from !== null && from.trim().length > 0;
  const hasTo = to !== undefined && to !== null && to.trim().length > 0;
  if (hasFrom !== hasTo) {
    throw new DomainRuleError('DATE_RANGE_INCOMPLETE');
  }
  if (!hasFrom || !hasTo || from === undefined || from === null || to === undefined || to === null) {
    return {};
  }

  const fromInstant = parseInstantStrict(from);
  const toInstant = parseInstantStrict(to);
  if (fromInstant === null || toInstant === null) {
    throw new DomainRuleError('DATE_RANGE_INVALID_INSTANT');
  }
  if (fromInstant.getTime() > toInstant.getTime()) {
    throw new DomainRuleError('DATE_RANGE_ORDER');
  }
  return { from: fromInstant, toExclusive: upperBoundToExclusive(toInstant) };
}

/**
 * Parses a strictly-numeric path id into BigInt. Anything else means the
 * addressed resource (under that id) cannot exist → typed *_NOT_FOUND error.
 */
export function parsePathId(raw: unknown, notFoundCode: string): bigint {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new DomainRuleError(notFoundCode);
  }
  try {
    return BigInt(raw);
  } catch {
    throw new DomainRuleError(notFoundCode);
  }
}

/** Coerces a digit-string id (DTO-validated) to BigInt. */
export function toBigIntId(value: string): bigint {
  return BigInt(value);
}

/** Coerces an optional digit-string id (DTO-validated) to BigInt. */
export function toOptionalBigInt(value: string | undefined): bigint | undefined {
  return value === undefined ? undefined : BigInt(value);
}
