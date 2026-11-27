import { Controller, Get, Query } from '@nestjs/common';
import { GlobalSearchQueryDto } from './search.dto';
import { SearchService } from './search.service';
import type { GlobalSearchResult } from './search.repository';

/**
 * `GET /api/v1/search?q=…` (wave FR-UX-006 + the search-completion wave): the
 * global search endpoint. The envelope is `{ data: [category], query }` —
 * without `category` the categories appear in a stable order (customers →
 * visits → analyses → payments) with an exact per-category total and a
 * bounded page of rows; with `category` (+ optional `page`/`pageSize`) the
 * envelope holds ONLY that domain so each results section paginates its own
 * probe server-side.
 */
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query() query: GlobalSearchQueryDto): Promise<{
    data: GlobalSearchResult['categories'];
    query: string;
  }> {
    return this.searchService.search(query);
  }
}
