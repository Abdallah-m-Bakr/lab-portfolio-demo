import { Prisma } from '@prisma/client';
import { isDatabaseUnreachable, mapPrismaError } from './prisma-error-mapping';

describe('mapPrismaError (Phase 02 groundwork for the Phase 03 exception filter)', () => {
  it('maps P2003 (FK restrict violation) to 409 RELATED_RECORDS_EXIST', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
      code: 'P2003',
      clientVersion: '5.22.0',
    });
    expect(mapPrismaError(error)).toEqual({
      statusCode: 409,
      code: 'RELATED_RECORDS_EXIST',
      messageKey: 'RELATED_RECORDS_EXIST',
    });
  });

  it('maps P2025 (record not found) to 404 NOT_FOUND', () => {
    const error = new Prisma.PrismaClientKnownRequestError('No record was found', {
      code: 'P2025',
      clientVersion: '5.22.0',
    });
    expect(mapPrismaError(error)).toEqual({ statusCode: 404, code: 'NOT_FOUND', messageKey: 'NOT_FOUND' });
  });

  it('leaves other Prisma codes and non-Prisma errors unmapped (generic handling stays)', () => {
    expect(
      mapPrismaError(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '5.22.0',
        }),
      ),
    ).toBeUndefined();
    expect(mapPrismaError(new Error('boom'))).toBeUndefined();
    expect(mapPrismaError(undefined)).toBeUndefined();
    expect(mapPrismaError(null)).toBeUndefined();
  });
});

describe('isDatabaseUnreachable (P1001 class for DATABASE_UNAVAILABLE, DR-40)', () => {
  it('detects the unreachable-database phrase on initialization and unknown-request errors', () => {
    const init = new Prisma.PrismaClientInitializationError(
      "Can't reach database server at localhost:15432",
      '5.22.0',
    );
    expect(isDatabaseUnreachable(init)).toBe(true);

    const unknownRequest = new Prisma.PrismaClientUnknownRequestError(
      "can't reach database server at localhost:15432 (P1001)",
      { clientVersion: '5.22.0' },
    );
    expect(isDatabaseUnreachable(unknownRequest)).toBe(true);
  });

  it('keeps every other failure generic (no borrowed DATABASE_UNAVAILABLE code)', () => {
    const otherInit = new Prisma.PrismaClientInitializationError('Database `nope` does not exist', '5.22.0');
    expect(isDatabaseUnreachable(otherInit)).toBe(false);
    expect(isDatabaseUnreachable(new Error('boom'))).toBe(false);
    expect(isDatabaseUnreachable(undefined)).toBe(false);
    expect(isDatabaseUnreachable(null)).toBe(false);
  });
});
