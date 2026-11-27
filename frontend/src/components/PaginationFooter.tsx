import './pagination-footer.css';

/**
 * PaginationFooter (DESIGN_SYSTEM §7 Table row: "pagination footer (page size
 * 20 default...)"; Phase 07 TASK §4.6 — the ONE shared footer on every
 * paginated surface): page navigation + localized page info + a page-size
 * select (default 20; the SRS §1.4 `pageSize ≤ 100` bound surfaces as the
 * select's options — 20/50/100 — so the client never even offers an
 * un-supported size, mirroring the server clamp).
 *
 * Localization stays caller-provided (Design-system convention). Page
 * changes scroll the owning table back to the top (the footer renders inside
 * the `.lms-table-wrap` slot rendered by `Table`).
 */

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginationLabels {
  prev: string;
  next: string;
  prevAria: string;
  nextAria: string;
  /** Accessible name of the footer navigation landmark. */
  navAria: string;
  /** Live region text for the current position: `{{page}} / {{totalPages}}`. */
  pageInfo: (page: number, totalPages: number) => string;
  /** Accessible label of the rows-per-page select. */
  pageSizeLabel: string;
}

export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export interface PaginationFooterProps {
  meta: PaginationMeta;
  /** The list's current page-size setting (mirrored back through the select). */
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  labels: PaginationLabels;
}

function scrollToTableTop(control: HTMLElement | null): void {
  control?.closest('.lms-table-wrap')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

export function PaginationFooter({
  meta,
  pageSize,
  onPageChange,
  onPageSizeChange,
  labels,
}: PaginationFooterProps): React.JSX.Element {
  const atFirst = meta.page <= 1;
  const atLast = meta.page >= meta.totalPages;
  const knownSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(pageSize);
  const options: number[] = knownSize
    ? [...PAGE_SIZE_OPTIONS]
    : [...PAGE_SIZE_OPTIONS, pageSize].sort((a, b) => a - b);

  return (
    <div className="lms-pagination" role="navigation" aria-label={labels.navAria}>
      <button
        type="button"
        className="lms-btn lms-btn--outline lms-btn--sm"
        disabled={atFirst}
        aria-label={labels.prevAria}
        onClick={(event) => {
          const moved = Math.max(1, meta.page - 1);
          onPageChange(moved);
          scrollToTableTop(event.currentTarget);
        }}
      >
        {labels.prev}
      </button>
      <span aria-live="polite" className="lms-pagination__info">
        {labels.pageInfo(meta.page, meta.totalPages)}
      </span>
      <button
        type="button"
        className="lms-btn lms-btn--outline lms-btn--sm"
        disabled={atLast}
        aria-label={labels.nextAria}
        onClick={(event) => {
          const moved = Math.min(meta.totalPages, meta.page + 1);
          onPageChange(moved);
          scrollToTableTop(event.currentTarget);
        }}
      >
        {labels.next}
      </button>
      <label className="lms-pagination__size">
        <span className="lms-pagination__size-label">{labels.pageSizeLabel}</span>
        <select
          className="lms-input lms-pagination__size-select"
          value={String(pageSize)}
          aria-label={labels.pageSizeLabel}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {options.map((option) => (
            <option key={option} value={String(option)}>
              {option}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
