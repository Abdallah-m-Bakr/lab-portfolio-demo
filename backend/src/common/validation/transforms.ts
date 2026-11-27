import { type TransformFnParams } from 'class-transformer';

/**
 * Trim helper for DTO string fields (name/phone/query values): the stored and
 * validated value is the trimmed string (SRS FR-CUST-001 "non-empty after
 * trim"). Applied BEFORE validation so empty-after-trim payloads fail
 * `isNotEmpty` deterministically.
 */
export function trimIfString(params: TransformFnParams): unknown {
  return typeof params.value === 'string' ? params.value.trim() : params.value;
}
