import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { trimIfString } from '../common/validation/transforms';
import { IsInstantString, stableMessage } from '../common/validation/validators';
import { PagedQueryDto } from '../common/validation/paged-query.dto';

const INSTANT_KEY = 'INVALID_INSTANT';

/**
 * `/api/v1/search` query DTO (wave FR-UX-006): one free-text query searched
 * across REAL fields only (customer name/phone, visit ids and doctor names,
 * analysis names/prices, payment amounts/method labels). No invented search
 * domain: the query is a plain 2..64-char string — the 2-char minimum matches
 * the client's debounced probe; shorter queries reject 422 and the UI never
 * sends them.
 *
 * Category pagination (search-completion wave): when `category` is present
 * the endpoint probes ONLY that domain and honors `page`/`pageSize` (shared
 * §1.4 clamps: page ≥ 1 default 1, pageSize default 20 clamped ≤ 100) so the
 * results screen can paginate each section independently server-side. When
 * `category` is ABSENT the legacy whole-envelope contract holds: all four
 * categories, 8 bounded rows each, page 1.
 *
 * Date-scoped probing (period + search consistency wave): the optional
 * `from`/`to` pair narrows the DATE-CARRYING domains — visits by `visitAt`,
 * analyses (line items) by their visit's `visitAt`, payments by `paidAt` —
 * with the same both-or-neither + strict-instant rules as the domain
 * endpoints (DR-45). Customers carry no date dimension, so a present pair
 * simply never matches them (the UI hides that section while a range is
 * applied); the pair is IGNORED when neither bound exists.
 */

const CATEGORY_INVALID = 'SEARCH_CATEGORY';

export type SearchCategoryKey = 'customers' | 'visits' | 'analyses' | 'payments';

/**
 * `/api/v1/search` query DTO — one free-text query searched across REAL
 * fields only (customer name/phone, visit ids and doctor names, analysis
 * names/prices, payment amounts/method labels).
 */
export class GlobalSearchQueryDto extends PagedQueryDto {
  /** Trimmed free text — numeric strings also match ids/amounts/prices. */
  @Transform(trimIfString)
  @IsString({ message: 'SEARCH_QUERY_LENGTH' })
  @Length(2, 64, { message: 'SEARCH_QUERY_LENGTH' })
  q!: string;

  /** Optional single-domain probe with page/pageSize (absent = legacy envelope). */
  @IsOptional()
  @IsIn(['customers', 'visits', 'analyses', 'payments'] as const, { message: CATEGORY_INVALID })
  category?: SearchCategoryKey;

  /** Optional inclusive visit/payment window lower bound (strict ISO instant). */
  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  from?: string;

  /** Optional inclusive visit/payment window upper bound (strict ISO instant). */
  @IsOptional()
  @IsInstantString(stableMessage(INSTANT_KEY))
  to?: string;
}
