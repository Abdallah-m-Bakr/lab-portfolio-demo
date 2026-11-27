/**
 * Builds the §1.4 error envelope for class-validator failures:
 * - `errors: [{ field, code, messageKey }]` with full property paths
 *   (indices included, e.g. `lineItems.1.price`);
 * - `messageKey` is per-field stable: custom decorators contribute their
 *   all-caps message key (e.g. `MONEY_MALFORMED`), other constraints map to
 *   `LEAF_FIELD + '_' + bucket` (e.g. `NAME_REQUIRED`);
 * - when several constraints fail on one field, the reported bucket is chosen
 *   by a DETERMINISTIC severity order (REQUIRED → INVALID_TYPE →
 *   INVALID_LENGTH → INVALID_FORMAT → INVALID_VALUE), never by the
 *   class-validator metadata enumeration order;
 * - query DTO violations → 422, body DTO violations → 400 (code/messageKey
 *   `VALIDATION_ERROR` in both cases; no constraint text leaves the server —
 *   the human wording is the frontend's re-localization job, DR-13).
 */
import { HttpStatus, HttpException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { BaseQueryDto } from './query-dto';

interface ErrorItem {
  field: string;
  code: string;
  messageKey: string;
}

interface ErrorEnvelope {
  statusCode: number;
  code: string;
  messageKey: string;
  message: string;
  errors: ErrorItem[];
}

type ConstraintBucket =
  'REQUIRED' | 'INVALID_TYPE' | 'INVALID_LENGTH' | 'INVALID_FORMAT' | 'INVALID_VALUE' | 'UNKNOWN_FIELD';

const CONSTRAINT_BUCKETS: Record<string, ConstraintBucket> = {
  isNotEmpty: 'REQUIRED',
  isDefined: 'REQUIRED',
  isString: 'INVALID_TYPE',
  isNumber: 'INVALID_TYPE',
  isBoolean: 'INVALID_TYPE',
  isEnum: 'INVALID_TYPE',
  isObject: 'INVALID_TYPE',
  isArray: 'INVALID_TYPE',
  isInt: 'INVALID_TYPE',
  isInstance: 'INVALID_TYPE',
  nestedValidation: 'INVALID_TYPE',
  eachValidation: 'INVALID_TYPE',
  maxLength: 'INVALID_LENGTH',
  minLength: 'INVALID_LENGTH',
  length: 'INVALID_LENGTH',
  arrayMaxSize: 'INVALID_LENGTH',
  arrayMinSize: 'INVALID_LENGTH',
  matches: 'INVALID_FORMAT',
  isDateString: 'INVALID_FORMAT',
  isInstanceReject: 'INVALID_VALUE',
  whitelistValidation: 'UNKNOWN_FIELD',
};

/** Stable machine-key pattern (all-caps snake) a decorator may inject as message. */
const STABLE_KEY = /^[A-Z][A-Z0-9_]+$/;

function bucketFor(constraintKey: string): ConstraintBucket {
  return CONSTRAINT_BUCKETS[constraintKey] ?? 'INVALID_VALUE';
}

function joinPath(prefix: string | undefined, property: string): string {
  return prefix === undefined || prefix.length === 0 ? property : `${prefix}.${property}`;
}

function unknownPropertyError(error: ValidationError): ErrorItem | null {
  if (error.constraints !== undefined && error.constraints.whitelistValidation !== undefined) {
    return { field: error.property, code: 'UNKNOWN_FIELD', messageKey: 'UNKNOWN_FIELD' };
  }
  return null;
}

/** Flattens one root ValidationError tree into stable §1.4 error items. */

/** Deterministic severity order for message-key selection (stable across
 * runs — never "whatever class-validator listed first"): REQUIRED beats
 * type, type beats length, length beats format, format beats value. */
const BUCKET_RANK: Record<ConstraintBucket, number> = {
  REQUIRED: 0,
  INVALID_TYPE: 1,
  INVALID_LENGTH: 2,
  INVALID_FORMAT: 3,
  INVALID_VALUE: 4,
  UNKNOWN_FIELD: 5,
};

function selectConstraintKey(constraints: Record<string, string>): { key: string; bucket: ConstraintBucket } {
  let best: { key: string; bucket: ConstraintBucket; rank: number } | undefined;
  for (const key of Object.keys(constraints)) {
    const bucket = bucketFor(key);
    const rank = BUCKET_RANK[bucket];
    if (best === undefined || rank < best.rank) {
      best = { key, bucket, rank };
    }
    if (best.rank === 0) {
      break; // REQUIRED wins outright; no lower-priority key can beat it
    }
  }
  if (best === undefined) {
    throw new Error('selectConstraintKey called with an empty constraints record');
  }
  return { key: best.key, bucket: best.bucket };
}

function flattenError(error: ValidationError, prefix = ''): ErrorItem[] {
  const unknownItem = unknownPropertyError(error);
  if (unknownItem !== null) {
    return [{ ...unknownItem, field: joinPath(prefix, error.property) }];
  }

  const items: ErrorItem[] = [];
  const path = joinPath(prefix, error.property);
  const leaf = error.property.length > 0 ? error.property : 'value';
  const constraints = error.constraints;
  if (constraints !== undefined && Object.keys(constraints).length > 0) {
    const { key, bucket } = selectConstraintKey(constraints);
    const customMessage = constraints[key];
    items.push({
      field: path,
      code: bucket,
      messageKey:
        typeof customMessage === 'string' && STABLE_KEY.test(customMessage)
          ? customMessage
          : `${leaf.toUpperCase()}_${bucket}`,
    });
  }
  for (const child of error.children ?? []) {
    // The child computes ITS OWN full path from `path` (joining again with
    // child.property here would duplicate the segment — e.g. the nested-DTO
    // probe reaches `lineItems.0.price`, never `lineItems.0.0.price.price`).
    items.push(...flattenError(child, path));
  }
  return items;
}

export function validationExceptionFactory(errors: ValidationError[]): HttpException {
  const items = errors.flatMap((root) => flattenError(root));
  // A query DTO failure (including an unknown query key) rejects with 422 per
  // FR-SEARCH-005 / A-19; body payloads reject with 400 (TASK §4.5).
  const fromQuery = errors.some((error) => error.target instanceof BaseQueryDto);
  const statusCode = fromQuery ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.BAD_REQUEST;

  const envelope: ErrorEnvelope = {
    statusCode,
    code: 'VALIDATION_ERROR',
    messageKey: 'VALIDATION_ERROR',
    message: 'Validation failed',
    errors: items,
  };
  return new HttpException(envelope, statusCode);
}
