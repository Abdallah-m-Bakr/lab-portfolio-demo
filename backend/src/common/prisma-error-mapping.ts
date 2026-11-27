import { Prisma } from '@prisma/client';

/**
 * Prisma error mapping groundwork (Phase 02 — TASK §6). The Phase 03
 * AllExceptionsFilter consumes this mapping; wiring it into the HTTP filter is
 * deliberately out of Phase 02 scope (no HTTP work yet — A-12).
 *
 * Stable §1.4 envelope fields (`statusCode`/`code`/`messageKey`) only — no
 * stack traces, SQL text, or infra details ever leave the server (SECURITY
 * §3, NFR-SEC-004). Localization happens frontend-side from `messageKey`
 * (DECISIONS DR-13).
 */
export interface MappedPrismaError {
  statusCode: number;
  code: string;
  messageKey: string;
}

/**
 * Maps the subset of Prisma request errors with project-defined semantics:
 * - `P2003` FK constraint violation → 409 `RELATED_RECORDS_EXIST`
 *   (delete-restrict per SRS §1.4 / FR-CUST-008 / FR-VISIT-007).
 * - `P2025` record not found → 404 `NOT_FOUND`.
 * Other Prisma errors return `undefined` (caller keeps its generic handling).
 */
export function mapPrismaError(error: unknown): MappedPrismaError | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case 'P2003':
        return { statusCode: 409, code: 'RELATED_RECORDS_EXIST', messageKey: 'RELATED_RECORDS_EXIST' };
      case 'P2025':
        return { statusCode: 404, code: 'NOT_FOUND', messageKey: 'NOT_FOUND' };
      default:
        return undefined;
    }
  }
  return undefined;
}

/**
 * Detects the P1001 class — the database server could not be REACHED at all
 * (stopped, wrong port, connection refused). Deliberately narrow: the
 * "can't reach" phrase on Prisma initialization/unknown-request errors.
 * Other initialization failures (missing schema, bad credentials) stay
 * generic internal errors instead of borrowing a code they are not.
 *
 * Prisma 5.22 exposes no `.code` on these classes (error codes surface only
 * on PrismaClientKnownRequestError), so detection keys on the message phrase,
 * which is stable Prisma output for P1001.
 */
export function isDatabaseUnreachable(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError
  ) {
    return /can't reach database server|P1001/i.test(error.message ?? '');
  }
  return false;
}
