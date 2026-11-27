import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Centralized Prisma access point (ARCHITECTURE §4: "PrismaModule/Service —
 * single client; DB access centralized").
 *
 * Phase 02 status: the generated client exists (schema + init migration),
 * so this service is the standard `extends PrismaClient` Nest pattern — every
 * repository injects the service directly and gets the fully typed client.
 *
 * Boot-time connection: `onModuleInit` connects eagerly when
 * `PRISMA_CONNECT_ON_BOOT` is not explicitly "false". The Phase 01 e2e suite
 * (health endpoint, DB-free by design, placeholder DATABASE_URL) sets the
 * variable to "false" so the app boots without PostgreSQL; in every other
 * environment a failed connect logs an error but does not crash the process —
 * Prisma reconnects on the first real query (NFR-REL-001 graceful failure;
 * the DB health check remains Phase 03 scope).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    if (process.env.PRISMA_CONNECT_ON_BOOT === 'false') {
      this.logger.log('Prisma connection on boot disabled (PRISMA_CONNECT_ON_BOOT=false)');
      return;
    }
    try {
      await this.$connect();
      this.logger.log('Prisma client connected');
    } catch (error) {
      this.logger.error(
        `Prisma connect failed at boot (will retry on first query): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Prisma client disconnected');
  }
}
