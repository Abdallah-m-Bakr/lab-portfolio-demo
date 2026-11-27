/**
 * Marker base class for QUERY DTOs (list/filter endpoints).
 *
 * The global ValidationPipe validates bodies AND query-parameter objects with
 * one exception factory; the task criteria split validation errors into 400
 * (body payload, e.g. unknown field in a POST — TASK §4.5) and 422 (query
 * filter problems — FR-SEARCH-005 "unknown filter → 422", ACCEPTANCE A-19).
 * Query DTOs extend this marker so the factory can tell the two apart.
 */
export class BaseQueryDto {}
