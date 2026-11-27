import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Shape returned by `GET /api/v1/health` (TASK 2 — unchanged liveness contract). */
export interface HealthStatus {
  status: 'ok';
}

/** Verdict about the database dependency as probed by the readiness endpoint. */
export type DatabaseHealth = 'up' | 'down' | 'unknown';

/**
 * Shape returned by `GET /api/v1/health/ready` (DR-40, additive during the
 * Phase 05 support pass): the backend process is reachable AND carries a
 * truthful database verdict. `unknown` means the probe was skipped (DB-free
 * boots such as the e2e environment) or hit its guard timeout — it never
 * pretends to be a success or a failure.
 */
export interface ReadinessStatus {
  status: 'ok' | 'degraded';
  backend: 'up';
  database: DatabaseHealth;
}

/**
 * Guard time so a hanging database cannot stall the periodic status probe.
 * Measured on this environment: a P1001 (down server) probe surfaces after
 * ~4.2 s of Prisma's own connection attempts — the guard must exceed that so
 * a down database reports `down` (truthful) instead of `unknown`; a genuinely
 * hung/stalled server still trips the guard into `unknown`.
 */
const DB_PROBE_TIMEOUT_MS = 10_000;

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  /** Static liveness probe. It must never require a database connection. */
  check(): HealthStatus {
    return { status: 'ok' };
  }

  /**
   * Readiness: the liveness guarantee PLUS a truthful database verdict
   * (DR-39). The probe is a bare `SELECT 1` under a short guard timeout —
   * a probe failure (Prisma initialization / unreachable server) reports
   * `down` and never a fabricated `ok`; a timeout reports `unknown` because
   * a hang is not evidence of "down". `PRISMA_CONNECT_ON_BOOT=false`
   * environments skip the probe and report `unknown` instead of a false
   * negative. Errors are swallowed deliberately: this endpoint must stay
   * answerable precisely when the database is the broken part.
   */
  async readiness(): Promise<ReadinessStatus> {
    if (process.env.PRISMA_CONNECT_ON_BOOT === 'false') {
      return { status: 'ok', backend: 'up', database: 'unknown' };
    }
    const probe = this.prisma.$queryRaw`SELECT 1`.then(
      () => 'up' as const,
      () => 'down' as const,
    );
    let clearGuardTimer: () => void = () => undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      const id = setTimeout(() => resolve('timeout'), DB_PROBE_TIMEOUT_MS);
      // A losing race must not leave a live timer behind (jest/worker exit
      // hygiene); every settle path clears it.
      clearGuardTimer = () => clearTimeout(id);
    });
    const outcome = await Promise.race([probe, timeout]);
    clearGuardTimer();
    if (outcome === 'timeout') {
      return { status: 'degraded', backend: 'up', database: 'unknown' };
    }
    if (outcome === 'down') {
      return { status: 'degraded', backend: 'up', database: 'down' };
    }
    return { status: 'ok', backend: 'up', database: 'up' };
  }
}
