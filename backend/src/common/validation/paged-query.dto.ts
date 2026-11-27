import { BaseQueryDto } from './query-dto';
import { IsNumericString, stableMessage } from './validators';
import { IsOptional } from 'class-validator';

/**
 * Shared pagination query fields (SRS §1.4: `page ≥ 1` default 1, `pageSize`
 * default 20 clamped server-side ≤ 100 — values ABOVE the maximum are clamped,
 * not rejected, per FR-SEARCH-006/A-19; malformatted values are rejected 422).
 *
 * Both values stay strings through validation: the repositories'
 * `normalizePagination` performs the coercion + clamping after the boundary
 * check, so a hostile `page=1e21` is rejected at the DTO (never reaches the
 * arithmetic) and a `pageSize=500` clamps exactly as specified.
 */
export class PagedQueryDto extends BaseQueryDto {
  @IsOptional()
  @IsNumericString(stableMessage('INVALID_FORMAT'))
  page?: string;

  @IsOptional()
  @IsNumericString(stableMessage('INVALID_FORMAT'))
  pageSize?: string;
}
