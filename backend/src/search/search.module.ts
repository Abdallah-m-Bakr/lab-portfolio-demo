import { Module } from '@nestjs/common';
import { VisitsModule } from '../visits/visits.module';
import { SearchController } from './search.controller';
import { SearchRepository } from './search.repository';
import { SearchService } from './search.service';

/**
 * Global search module (wave FR-UX-006): read-only probes across the core
 * domains; no transactional coupling — repositories stay thin and the service
 * composes the bounded category results. `VisitsModule` is imported so the
 * visits probe reuses `VisitsRepository.listByIds` (the same row mapping the
 * visits page renders) instead of a parallel shape.
 */
@Module({
  imports: [VisitsModule],
  controllers: [SearchController],
  providers: [SearchRepository, SearchService],
})
export class SearchModule {}
