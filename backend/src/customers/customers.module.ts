import { Module } from '@nestjs/common';
import { CustomersRepository } from './customers.repository';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { ReportsModule } from '../reports/reports.module';
import { VisitsModule } from '../visits/visits.module';

/**
 * Customers module (Phase 03): joins the Phase 02 repository with the
 * service/controller layer (A-01..A-06). Reuses `VisitsModule` for the
 * customer visit history (FR-CUST-007) and `ReportsModule` for the wave
 * financial summary — the SAME balance engine as the reports (DR-52).
 */
@Module({
  imports: [VisitsModule, ReportsModule],
  controllers: [CustomersController],
  providers: [CustomersRepository, CustomersService],
  exports: [CustomersRepository],
})
export class CustomersModule {}
