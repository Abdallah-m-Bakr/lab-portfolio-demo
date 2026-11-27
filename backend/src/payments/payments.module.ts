import { Module } from '@nestjs/common';
import { PaymentsRepository } from './payments.repository';
import { PaymentTransactions } from './payments.transaction';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { VisitsModule } from '../visits/visits.module';

/**
 * Payments module (Phase 03): the Phase 02 repository + transaction toolkit
 * joined with the service/controller layer. `VisitsModule` is reused so the
 * mutation responses can carry freshly derived visit totals (FR-PAY-001).
 */
@Module({
  imports: [VisitsModule],
  controllers: [PaymentsController],
  providers: [PaymentsRepository, PaymentTransactions, PaymentsService],
  exports: [PaymentsRepository, PaymentTransactions],
})
export class PaymentsModule {}
