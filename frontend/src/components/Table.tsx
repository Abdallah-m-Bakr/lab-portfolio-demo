import type { ReactNode } from 'react';
import { EmptyState } from './EmptyState';
import './table.css';

/**
 * Table (DESIGN_SYSTEM §7): 12px/500 muted header, 44px rows, hover highlight,
 * optional zebra, money/numeric columns end-aligned with tabular numerals
 * (DR-16), direction mirrors via logical properties, sticky header for long
 * lists, pagination-ready footer slot. Empty data renders the EmptyState.
 */

export interface TableColumn<Row> {
  key: string;
  /** Header cell text (caller-localized). */
  header: string;
  /** Numeric/money columns align to the inline-end with tabular digits. */
  numeric?: boolean;
  /** Optional header width hint. */
  width?: string;
  /** Renders the cell; defaults to the property value as text. */
  render?: (row: Row) => ReactNode;
}

export interface TableProps<Row> {
  columns: Array<TableColumn<Row>>;
  rows: Row[];
  /** Stable row key. */
  getRowId: (row: Row) => string;
  /** Accessible caption (caller-localized). */
  caption?: string;
  /** Localized empty-state title when rows are absent. */
  emptyTitle: string;
  /** Optional localized empty-state description. */
  emptyDescription?: string;
  /** Sticky header (long lists). */
  stickyHeader?: boolean;
  /** Pagination footer slot (localization by the caller). */
  footer?: ReactNode;
  zebra?: boolean;
}

function cellText<Row>(row: Row, key: string): string {
  const value = (row as Record<string, unknown>)[key];
  return value === undefined || value === null ? '' : String(value);
}

export function Table<Row>({
  columns,
  rows,
  getRowId,
  caption,
  emptyTitle,
  emptyDescription,
  stickyHeader = false,
  footer,
  zebra = false,
}: TableProps<Row>): React.JSX.Element {
  const wrapClass = stickyHeader ? 'lms-table-wrap lms-table-wrap--sticky' : 'lms-table-wrap';
  if (rows.length === 0) {
    const empty = <EmptyState title={emptyTitle} description={emptyDescription} />;
    return stickyHeader ? (
      <div className="lms-table-shell">
        <div className={wrapClass}>{empty}</div>
      </div>
    ) : (
      <div className={wrapClass}>{empty}</div>
    );
  }

  if (stickyHeader) {
    /* Sticky-cap split (mobile bottom-nav audit): the capped wrap keeps the
     * table + sticky header inside its 480px internal scroll, while the
     * pagination footer lives OUTSIDE that scroll box (direct child of the
     * chromeed shell). A footer inside the capped wrap was clipped behind a
     * second, hidden scrollbar — «السابق/التالي» and the page-size select
     * were effectively unreachable below the fold even when the page itself
     * was fully scrolled. Page controls belong to the page, not the table
     * scroll area. */
    const tableNode = (
      <table className={zebra ? 'lms-table lms-table--zebra' : 'lms-table'}>
        {caption !== undefined ? <caption className="lms-sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={
                  column.numeric === true ? 'lms-table__th lms-table__cell--numeric' : 'lms-table__th'
                }
                style={column.width === undefined ? undefined : { inlineSize: column.width }}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowId(row)} className="lms-table__row">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={
                    column.numeric === true ? 'lms-table__td lms-table__cell--numeric' : 'lms-table__td'
                  }
                >
                  {column.render === undefined ? cellText(row, column.key) : column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
    return (
      <div className="lms-table-shell">
        <div className={wrapClass}>{tableNode}</div>
        {footer !== undefined ? <div className="lms-table__footer">{footer}</div> : undefined}
      </div>
    );
  }

  return (
    <div className={wrapClass}>
      <table className={zebra ? 'lms-table lms-table--zebra' : 'lms-table'}>
        {caption !== undefined ? <caption className="lms-sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={
                  column.numeric === true ? 'lms-table__th lms-table__cell--numeric' : 'lms-table__th'
                }
                style={column.width === undefined ? undefined : { inlineSize: column.width }}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowId(row)} className="lms-table__row">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={
                    column.numeric === true ? 'lms-table__td lms-table__cell--numeric' : 'lms-table__td'
                  }
                >
                  {column.render === undefined ? cellText(row, column.key) : column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {footer !== undefined ? <div className="lms-table__footer">{footer}</div> : undefined}
    </div>
  );
}
