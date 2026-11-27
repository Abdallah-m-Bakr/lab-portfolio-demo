/**
 * Error mapping (TASK §4.6, A-13; SRS §1.4 / DECISIONS DR-13).
 *
 * Backend errors are code-first: the envelope carries a stable `messageKey`.
 * This module resolves `api.<messageKey>` against the i18n resources for both
 * languages and obeys the security rules:
 * - unknown keys fall back to a localized generic message — raw codes and raw
 *   exception text are NEVER rendered to the user;
 * - development builds additionally warn on the console (dev-flagged only);
 * - envelope-level `details` (e.g. `maxAllowed`) feed i18next interpolation.
 */
import i18n from '../i18n';
import { ApiError, type ApiErrorItem } from './client';

/** Localized per-field validation line (field label resolved by callers). */
export interface FieldErrorView {
  field: string;
  message: string;
}

/** Everything the UI needs to render a localized error. */
export interface LocalizedApiError {
  /** Ready-to-render localized main message. */
  message: string;
  /** Per-field localized messages (validation envelopes). */
  fieldErrors: FieldErrorView[];
  /** True when the request never reached the server (network failure). */
  isNetworkFailure: boolean;
}

const GENERIC_KEY = 'errors.generic';
const NETWORK_KEY = 'errors.network';
const API_KEY_PREFIX = 'api.';

/** Checks `api.<messageKey>` presence in the resources. */
export function hasApiMessageKey(messageKey: string): boolean {
  return i18n.exists(`${API_KEY_PREFIX}${messageKey}`);
}

/** maps a backend `messageKey` to its localized message (`api.<key>`). */
export function mapApiMessageKey(
  messageKey: string,
  values?: Readonly<Record<string, string | number>>,
): string {
  const key = `${API_KEY_PREFIX}${messageKey}`;
  if (!i18n.exists(key)) {
    if (import.meta.env.DEV) {
      console.warn(`[errorMapping] unknown api messageKey "${messageKey}" — generic fallback`);
    }
    return i18n.t(GENERIC_KEY) as string;
  }
  if (values === undefined) {
    return i18n.t(key) as string;
  }
  return i18n.t(key, { ...values }) as string;
}

/** Converts any thrown value into a fully localized, renderable error view. */
export function describeApiError(error: unknown): LocalizedApiError {
  if (error instanceof ApiError) {
    const fieldErrors = (error.fieldErrors ?? []).map((item: ApiErrorItem) => ({
      field: item.field,
      message: mapApiMessageKey(item.messageKey),
    }));
    const message =
      error.isNetworkFailure && i18n.exists(NETWORK_KEY)
        ? (i18n.t(NETWORK_KEY) as string)
        : mapApiMessageKey(error.apiMessageKey, error.details);
    return { message, fieldErrors, isNetworkFailure: error.isNetworkFailure };
  }
  if (import.meta.env.DEV) {
    console.warn('[errorMapping] non-ApiError thrown to UI — generic fallback used', error);
  }
  return {
    message: i18n.t(GENERIC_KEY) as string,
    fieldErrors: [],
    isNetworkFailure: false,
  };
}
