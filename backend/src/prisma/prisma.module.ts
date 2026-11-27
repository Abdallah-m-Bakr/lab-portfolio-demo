import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Global Prisma module (ARCHITECTURE §4: single client; DB access
 * centralized). Phase 02: domain modules (customers/visits/payments
 * repositories) inject `PrismaService` without re-importing this module.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
