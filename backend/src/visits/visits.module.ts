import { Module } from '@nestjs/common';
import { VisitsRepository } from './visits.repository';
import { VisitsService } from './visits.service';
import { VisitsController, AnalysesController } from './visits.controller';

/**
 * Visits module (Phase 03): the Phase 02 aggregate repository joined with the
 * service/controller layer. Line items belong to the visit aggregate, so the
 * `/analyses` search endpoint (FR-SEARCH-002) is served from this module too.
 * The global-search module reuses `VisitsRepository` (imported there) so the
 * search visit rows come from the SAME mapping the visits page renders
 * (search-completion wave).
 */
@Module({
  controllers: [VisitsController, AnalysesController],
  providers: [VisitsRepository, VisitsService],
  exports: [VisitsRepository],
})
export class VisitsModule {}
