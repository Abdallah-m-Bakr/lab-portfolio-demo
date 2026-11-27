import { HealthService } from './health.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('HealthService (unit)', () => {
  const prismaStub = () => ({ $queryRaw: jest.fn() }) as unknown as PrismaService;

  it('reports the documented liveness payload {status:"ok"}', () => {
    const service = new HealthService(prismaStub());
    expect(service.check()).toEqual({ status: 'ok' });
  });

  it('liveness requires no database connection (no Prisma client access)', () => {
    // `check()` stays additive-free: the service must not probe Prisma for it.
    const stub = prismaStub();
    const service = new HealthService(stub);
    expect(() => service.check()).not.toThrow();
    expect(stub.$queryRaw).not.toHaveBeenCalled();
  });

  describe('readiness (DR-40)', () => {
    const ORIGINAL_FLAG = process.env.PRISMA_CONNECT_ON_BOOT;

    beforeEach(() => {
      delete process.env.PRISMA_CONNECT_ON_BOOT;
    });

    afterAll(() => {
      process.env.PRISMA_CONNECT_ON_BOOT = ORIGINAL_FLAG;
    });

    it('skips the probe in DB-free boots and reports unknown (never a false negative)', async () => {
      process.env.PRISMA_CONNECT_ON_BOOT = 'false';
      const stub = prismaStub();
      const service = new HealthService(stub);
      await expect(service.readiness()).resolves.toEqual({
        status: 'ok',
        backend: 'up',
        database: 'unknown',
      });
      expect(stub.$queryRaw).not.toHaveBeenCalled();
    });

    it('probes with SELECT 1 and reports up on success', async () => {
      const stub = prismaStub();
      (stub.$queryRaw as jest.Mock).mockResolvedValue([{ '?column?': 1 }]);
      const service = new HealthService(stub);
      await expect(service.readiness()).resolves.toEqual({
        status: 'ok',
        backend: 'up',
        database: 'up',
      });
      expect(stub.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('reports down (degraded, not ok) when the probe fails — unreachable database class', async () => {
      const stub = prismaStub();
      (stub.$queryRaw as jest.Mock).mockRejectedValue(
        new Error("Can't reach database server at localhost:15432"),
      );
      const service = new HealthService(stub);
      await expect(service.readiness()).resolves.toEqual({
        status: 'degraded',
        backend: 'up',
        database: 'down',
      });
    });

    it('reports unknown (degraded) when the probe hangs, via the guard timeout', async () => {
      jest.useFakeTimers();
      try {
        const stub = prismaStub();
        (stub.$queryRaw as jest.Mock).mockReturnValue(new Promise(() => undefined));
        const service = new HealthService(stub);
        const pending = service.readiness();
        const assertion = expect(pending).resolves.toEqual({
          status: 'degraded',
          backend: 'up',
          database: 'unknown',
        });
        // The prod guard is 10 s (measured P1001 latency ≈ 4.2 s); advance past it.
        await jest.advanceTimersByTimeAsync(10_100);
        await assertion;
      } finally {
        jest.useRealTimers();
      }
    }, 10_000);
  });
});
