import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { HealthModule } from './health/health.module';
import { PaymentsModule } from './payments/payments.module';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module';
import { PrismaModule } from './prisma/prisma.module';
import { ReportsModule } from './reports/reports.module';
import { SearchModule } from './search/search.module';
import { validateEnv } from './config/env.validation';
import { VisitsModule } from './visits/visits.module';

/**
 * Phase 03 composition root: the complete `/api/v1` surface (health,
 * customers, visits, analyses search, payments, reports) over the Phase 02
 * repositories/transaction toolkit. `databaseUrl` is unused by wiring but
 * validated at boot (see env.validation).
 * Phase 05 adds the read-only `dashboard` aggregate endpoint (DR-36..DR-38).
 * Wave adds the global search endpoint (FR-UX-006).
 */
@Module({
  imports: [
    // Env loading + validation: files relative to the app dir (backend/.env) and
    // the repository root .env; values are validated by `validateEnv` (zod).
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../.env'],
      validate: validateEnv,
    }),
    HealthModule,
    PrismaModule,
    CustomersModule,
    VisitsModule,
    PaymentsModule,
    PaymentMethodsModule,
    ReportsModule,
    DashboardModule,
    SearchModule,
  ],
})
export class AppModule {}
