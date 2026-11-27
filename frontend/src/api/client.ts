/**
 * Centralized typed API client (ARCHITECTURE §3, TASK §4.6).
 *
 * - Base URL comes from env (`VITE_API_BASE_URL`, default same-origin
 *   `/api/v1`). No secrets/keys are ever embedded in the client bundle — the
 *   client consumes the same-origin `/api` surface only.
 * - Non-2xx responses are parsed against the backend SRS §1.4 error envelope
 *   (`{ statusCode, code, messageKey, message, details?, errors? }`) and
 *   rethrown as a typed `ApiError` carrying the stable machine fields — the
 *   `errorMapping` module turns them into localized UI text (never raw codes).
 * - Network failures (server unreachable) surface as a typed `ApiError` too.
 */

/** Env-provided base for the API, defaulting to the same-origin prefix. */
export const API_BASE_URL: string = (() => {
  const fromEnv = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (fromEnv === '') {
    return '/api/v1';
  }
  return fromEnv.endsWith('/') ? fromEnv.replace(/\/+$/, '') : fromEnv;
})();

/** Per-field validation error item from the backend envelope (SRS §1.4). */
export interface ApiErrorItem {
  field: string;
  code: string;
  messageKey: string;
}

/** SRS §1.4 error envelope. */
export interface ApiErrorEnvelope {
  statusCode: number;
  code: string;
  messageKey: string;
  message: string;
  details?: Readonly<Record<string, string>>;
  errors?: ApiErrorItem[];
}

/** Typed error carrying the backend envelope (code-first contract, DR-13). */
export class ApiError extends Error {
  /** HTTP status; `undefined` for network-level failures. */
  readonly statusCode: number | undefined;
  /** Stable machine code (envelope `code`, or synthesized for network-level). */
  readonly apiCode: string;
  /** Stable localized-lookup key from the backend. */
  readonly apiMessageKey: string;
  readonly details?: Readonly<Record<string, string>>;
  readonly fieldErrors?: ApiErrorItem[];
  /** True when the request could not reach the server at all. */
  readonly isNetworkFailure: boolean;

  constructor(init: {
    statusCode?: number;
    apiCode: string;
    apiMessageKey: string;
    message?: string;
    details?: Readonly<Record<string, string>>;
    fieldErrors?: ApiErrorItem[];
    isNetworkFailure?: boolean;
  }) {
    super(init.message ?? init.apiCode);
    this.name = 'ApiError';
    this.statusCode = init.statusCode;
    this.apiCode = init.apiCode;
    this.apiMessageKey = init.apiMessageKey;
    this.details = init.details;
    this.fieldErrors = init.fieldErrors;
    this.isNetworkFailure = init.isNetworkFailure ?? false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Parses a non-2xx response body into the envelope (or a fallback shape). */
function parseErrorEnvelope(status: number, body: unknown): ApiError {
  if (isRecord(body) && typeof body.code === 'string' && typeof body.messageKey === 'string') {
    const fieldErrors = Array.isArray(body.errors)
      ? body.errors
          .filter(isRecord)
          .map((item) => ({
            field: String(item.field ?? ''),
            code: String(item.code ?? ''),
            messageKey: String(item.messageKey ?? ''),
          }))
          .filter((item) => item.field !== '')
      : undefined;
    const details = isRecord(body.details)
      ? (Object.fromEntries(
          Object.entries(body.details).map(([key, value]) => [key, String(value)]),
        ) as Record<string, string>)
      : undefined;
    return new ApiError({
      statusCode: status,
      apiCode: body.code,
      apiMessageKey: body.messageKey,
      message: typeof body.message === 'string' ? body.message : undefined,
      details,
      fieldErrors,
    });
  }
  return new ApiError({
    statusCode: status,
    apiCode: 'UNKNOWN_HTTP_ERROR',
    apiMessageKey: 'UNKNOWN_HTTP_ERROR',
  });
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
      ...init,
    });
  } catch (cause) {
    throw new ApiError({
      apiCode: 'NETWORK_ERROR',
      apiMessageKey: 'NETWORK_ERROR',
      isNetworkFailure: true,
      message: `API ${path} request failed: ${String(cause)}`,
    });
  }
  if (!response.ok) {
    let body: unknown | undefined;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    throw parseErrorEnvelope(response.status, body);
  }
  try {
    // `204 No Content` is a success with an EMPTY body (delete flows): parse
    // only when the status actually carries a payload, otherwise a successful
    // delete was previously misread as MALFORMED_SUCCESS (Phase 08 A-08).
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  } catch {
    throw new ApiError({
      statusCode: response.status,
      apiCode: 'MALFORMED_SUCCESS',
      apiMessageKey: 'MALFORMED_SUCCESS',
    });
  }
}

/** Generic typed GET against the versioned API. */
export function apiGet<T>(path: string): Promise<T> {
  return requestJson<T>(path, { method: 'GET' });
}

/** Generic typed JSON-body request against the versioned API. */
export function apiSend<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  return requestJson<T>(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
