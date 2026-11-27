import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainRuleError } from '../../domain/errors';
import { DOMAIN_ERROR_STATUS } from '../error-codes';
import { isDatabaseUnreachable, mapPrismaError } from '../prisma-error-mapping';

/**
 * SRS §1.4 error envelope producer (completing the Phase 01/02 groundwork):
 * `{ statusCode, code, messageKey, message, details?, errors? }`.
 *
 * Error-family mapping (stable machine identifiers only — never stack traces,
 * SQL fragments, or infrastructure details toward the client, NFR-SEC-004):
 * - validation envelopes are pre-composed by the ValidationPipe exception
 *   factory (query DTOs → 422, body DTOs → 400),
 * - `DomainRuleError` → HTTP status from the `DOMAIN_ERROR_STATUS` registry
 *   (payment balance → 422, delete-restrict → 409, not-found → 404, …) with
 *   the rule violation's optional `details` (e.g. the maximal allowed amount),
 * - mapped Prisma known-request errors (P2003 → 409 restrict, P2025 → 404),
 * - P1001-class unreachable database → `DATABASE_UNAVAILABLE` envelope (still
 *   HTTP 500, but the dedicated truthful code so the UI names the real cause,
 *   DR-40),
 * - body-parser transport errors (`entity.too.large` → 413 per NFR-SEC-006,
 *   malformed JSON → 400),
 * - fallback → generic 500.
 *
 * Structured logging happens for 5xx ONLY and is PII-safe (NFR-REL-002 /
 * TASK §4.8): the path is logged without the query string (which can carry
 * search names/phones), the request body is never logged.
 */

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
  details?: Readonly<Record<string, string>>;
  errors?: ErrorItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function internalError(): ErrorEnvelope {
  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL_ERROR',
    messageKey: 'INTERNAL_ERROR',
    message: 'Internal server error',
  };
}

/**
 * The P1001 class keeps the 500 family (nothing reached through this request
 * can succeed while the data dependency is down — no lying about the class),
 * but with a DEDICATED truthful code so operators/users see the real problem
 * ("database unreachable") instead of the vague generic internal error. The
 * UI localizes it via `api.DATABASE_UNAVAILABLE` (DR-40).
 */
function databaseUnavailableError(): ErrorEnvelope {
  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'DATABASE_UNAVAILABLE',
    messageKey: 'DATABASE_UNAVAILABLE',
    message: 'Database unavailable',
  };
}

/** 4xx envelope for body-parser transport rejections (NFR-SEC-006 probes). */
function transportErrorEnvelope(error: unknown): ErrorEnvelope | null {
  if (!isRecord(error) || typeof error.type !== 'string') {
    return null;
  }
  if (error.type === 'entity.too.large') {
    return {
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'REQUEST_TOO_LARGE',
      messageKey: 'REQUEST_TOO_LARGE',
      message: 'Request body too large',
    };
  }
  if (error.type.startsWith('entity.parse')) {
    return {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'VALIDATION_ERROR',
      messageKey: 'VALIDATION_ERROR',
      message: 'Request body could not be parsed',
    };
  }
  return null;
}

function envelopeForDomainRuleError(rule: DomainRuleError): ErrorEnvelope {
  const statusCode = DOMAIN_ERROR_STATUS[rule.code];
  // An unregistered domain code cannot be mapped to a documented envelope:
  // it is treated as an internal error (logged as 5xx) instead of being guessed.
  if (statusCode === undefined) {
    return internalError();
  }
  return {
    statusCode,
    code: rule.code,
    messageKey: rule.code,
    message: 'Request rejected',
    ...(rule.details === undefined ? {} : { details: rule.details }),
  };
}

function statusesEqualEnvelope(exception: HttpException): ErrorEnvelope | null {
  // Shape contract with the ValidationPipe exception factory: a HttpException
  // whose payload already carries `statusCode` + `code` + `messageKey` is a
  // finished §1.4 envelope and passes through unchanged.
  const payload = exception.getResponse();
  if (!isRecord(payload)) {
    return null;
  }
  if (
    typeof payload.statusCode !== 'number' ||
    typeof payload.code !== 'string' ||
    typeof payload.messageKey !== 'string'
  ) {
    return null;
  }
  const envelope: ErrorEnvelope = {
    statusCode: payload.statusCode,
    code: payload.code,
    messageKey: payload.messageKey,
    message: typeof payload.message === 'string' ? payload.message : 'Request rejected',
  };
  if (isRecord(payload.details)) {
    envelope.details = extractStringValues(payload.details);
  }
  if (Array.isArray(payload.errors)) {
    envelope.errors = (payload.errors as unknown[]).filter(isErrorItem);
  }
  return envelope;
}

function plainHttpExceptionEnvelope(exception: HttpException): ErrorEnvelope {
  const statusCode = exception.getStatus();
  const payload = exception.getResponse();
  let code: string | undefined;
  let message: string | undefined;
  let errors: ErrorItem[] | undefined;

  if (typeof payload === 'string') {
    message = payload;
  } else if (isRecord(payload)) {
    if (typeof payload.message === 'string' && payload.message.length > 0) {
      message = payload.message;
    }
    if (Array.isArray(payload.message) && payload.message.every((item) => typeof item === 'string')) {
      errors = (payload.message as string[]).map((item) => ({
        field: '',
        code: 'VALIDATION_ERROR',
        messageKey: item,
      }));
      message = 'Validation failed';
    }
    if (typeof payload.code === 'string') {
      code = payload.code;
    }
  }

  const resolvedCode = code ?? defaultCodeFor(statusCode);
  return {
    statusCode,
    code: resolvedCode,
    messageKey: resolvedCode,
    message: message ?? 'Request rejected',
    ...(errors === undefined ? {} : { errors }),
  };
}

function defaultCodeFor(statusCode: number): string {
  if (statusCode === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
  if (statusCode === HttpStatus.METHOD_NOT_ALLOWED) return 'METHOD_NOT_ALLOWED';
  if (statusCode === HttpStatus.BAD_REQUEST) return 'VALIDATION_ERROR';
  return 'REQUEST_ERROR';
}

function extractStringValues(details: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

function isErrorItem(value: unknown): value is ErrorItem {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.code === 'string' &&
    typeof value.messageKey === 'string'
  );
}

/**
 * Strips the message from an error stack: V8 stacks open with
 * `ErrorName: message` and the message itself may carry PIIs (persona data a
 * service interpolated into the reason text). The logged stack therefore keeps
 * the error NAME as its header plus the pure source-location frames — the
 * 5xx log stays name/stack-only (NFR-REL-002).
 */
function sanitizeStack(headerLine: string, stack: string | undefined): string {
  if (stack === undefined) {
    return headerLine;
  }
  const [, ...frames] = stack.split('\n');
  return [headerLine, ...frames].join('\n');
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let envelope: ErrorEnvelope;

    if (exception instanceof HttpException) {
      envelope = statusesEqualEnvelope(exception) ?? plainHttpExceptionEnvelope(exception);
    } else if (exception instanceof DomainRuleError) {
      envelope = envelopeForDomainRuleError(exception);
    } else {
      const prismaMapped = mapPrismaError(exception);
      if (prismaMapped !== undefined) {
        envelope = {
          statusCode: prismaMapped.statusCode,
          code: prismaMapped.code,
          messageKey: prismaMapped.messageKey,
          message: 'Request rejected',
        };
      } else {
        const transport = transportErrorEnvelope(exception);
        envelope =
          transport ?? (isDatabaseUnreachable(exception) ? databaseUnavailableError() : internalError());
      }
    }

    if (envelope.statusCode >= 500) {
      this.logServerError(request, exception);
    }

    response.status(envelope.statusCode).json(envelope);
  }

  /**
   * Structured, non-PII 5xx logging (NFR-REL-002 / TASK §4.8): path only (the
   * query string can carry search names/phones and is stripped), request body
   * never logged, error payload limited to the error name + STACK FRAMES
   * (the frame lines are pure source locations — the V8 stack header
   * `Name: message` is reduced to the bare name so the error message, which
   * may embed user data, never reaches the log).
   */
  private logServerError(request: Request, exception: unknown): void {
    const withoutQuery = request.url.split('?')[0] ?? request.url;
    const { method } = request;
    if (exception instanceof Error) {
      this.logger.error(
        JSON.stringify({
          type: 'http_500',
          method,
          path: withoutQuery,
          errorName: exception.name,
          stack: sanitizeStack(exception.name, exception.stack),
        }),
      );
      return;
    }
    this.logger.error(
      JSON.stringify({
        type: 'http_500',
        method,
        path: withoutQuery,
        errorName: 'unknown',
        stack: sanitizeStack('unknown', String(exception)),
      }),
    );
  }
}
