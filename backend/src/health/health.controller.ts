import { Controller, Get } from '@nestjs/common';
import { HealthService, type ReadinessStatus, type HealthStatus } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /**
   * Liveness (TASK 2): static payload, database-free by design. Its meaning
   * and shape are frozen (`{status:"ok"}`) so existing monitors/tests keep
   * their semantics; richer truth lives on `/health/ready`.
   */
  @Get()
  check(): HealthStatus {
    return this.healthService.check();
  }

  /**
   * Readiness (DR-40): liveness PLUS a truthful database verdict for the
   * shell status indicator. Public like liveness; additive, so `GET /health`
   * consumers are untouched.
   */
  @Get('ready')
  readiness(): Promise<ReadinessStatus> {
    return this.healthService.readiness();
  }
}
