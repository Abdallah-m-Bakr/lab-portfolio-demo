import { Injectable } from '@nestjs/common';
import { GlobalSearchQueryDto, type SearchCategoryKey } from './search.dto';
import {
  SearchRepository,
  type GlobalSearchResult,
  type SearchCustomerHit,
  type SearchLineItemHit,
  type SearchPaymentHit,
} from './search.repository';
import { normalizePagination } from '../common/pagination';
import { resolveRangePair, type ResolvedRange } from '../common/query/query-helpers';
import type { SearchDateWindow } from './search.repository';

/**
 * Global search service (wave FR-UX-006 + the search-completion wave): ONE
 * query probes the REAL fields of each domain IN PARALLEL with per-category
 * LIMITs. Categories always return the same key order so the UI renders
 * stable sections; each category carries its exact total so pagination never
 * shows a fabricated count.
 *
 * Two call shapes on the SAME endpoint:
 * - legacy (no `category`): all four categories, page 1, 8 bounded rows
 *   each — the original whole-envelope contract;
 * - paged (`category` present): ONLY that domain, with page/pageSize through
 *   the shared §1.4 clamp (default 20, ≤ 100) so each results section
 *   paginates independently server-side; the client never loads a whole
 *   table to slice it locally.
 */
@Injectable()
export class SearchService {
  /** Legacy envelope row cap per category (bounded-results rule). */
  static readonly CATEGORY_ROW_LIMIT = 8;

  /** Paged-probe default page size (§1.4 default; the clamp caps at 100). */
  static readonly DEFAULT_PAGE_SIZE = 20;

  constructor(private readonly searchRepository: SearchRepository) {}

  async search(
    dto: GlobalSearchQueryDto,
  ): Promise<{ data: GlobalSearchResult['categories']; query: string }> {
    const q = dto.q;
    // Date-scoped probing (period + search consistency): the optional
    // both-or-neither instant pair resolves ONCE here and narrows every
    // DATE-CARRYING domain probe below (visits by visitAt, analyses by the
    // parent visit's visitAt, payments by paidAt). Customers carry no date
    // dimension and are probed WITHOUT a window — the UI hides that section
    // while a range is applied, so a dated screen never shows un-dated rows.
    const range: ResolvedRange = resolveRangePair(dto.from, dto.to);
    const window: SearchDateWindow = { from: range.from, toExclusive: range.toExclusive };

    if (dto.category !== undefined) {
      const { pageSize, skip, take } = normalizePagination({
        page: dto.page,
        pageSize: dto.pageSize ?? SearchService.DEFAULT_PAGE_SIZE,
      });
      const probe = await this.probe(dto.category, q, take, skip, window);
      return {
        data: [{ key: dto.category, limit: pageSize, total: probe.total, rows: probe.rows }],
        query: q,
      };
    }

    const limit = SearchService.CATEGORY_ROW_LIMIT;
    const [customers, visits, analyses, payments] = await Promise.all([
      this.searchRepository.findCustomers(q, limit),
      this.searchRepository.findVisits(q, limit, 0, window),
      this.searchRepository.findLineItems(q, limit, 0, window),
      this.searchRepository.findPayments(q, limit, 0, window),
    ]);

    const categories: GlobalSearchResult['categories'] = [
      { key: 'customers', limit, total: customers.total, rows: customers.rows },
      { key: 'visits', limit, total: visits.total, rows: visits.rows },
      { key: 'analyses', limit, total: analyses.total, rows: analyses.rows },
      { key: 'payments', limit, total: payments.total, rows: payments.rows },
    ];
    return { data: categories, query: q };
  }

  /** One domain probe with the shared DTO-free rows (the type narrows by key). */
  private async probe(
    category: SearchCategoryKey,
    q: string,
    take: number,
    skip: number,
    window: SearchDateWindow,
  ): Promise<{ total: number; rows: GlobalSearchResult['categories'][number]['rows'] }> {
    if (category === 'customers') {
      const { total, rows } = await this.searchRepository.findCustomers(q, take, skip);
      return { total, rows };
    }
    if (category === 'visits') {
      const { total, rows } = await this.searchRepository.findVisits(q, take, skip, window);
      return { total, rows };
    }
    if (category === 'analyses') {
      const { total, rows } = await this.searchRepository.findLineItems(q, take, skip, window);
      return { total, rows };
    }
    const { total, rows } = await this.searchRepository.findPayments(q, take, skip, window);
    return { total, rows };
  }
}

// Type surface re-exports keep the controller's return type informative.
export type { SearchCustomerHit, SearchLineItemHit, SearchPaymentHit };
