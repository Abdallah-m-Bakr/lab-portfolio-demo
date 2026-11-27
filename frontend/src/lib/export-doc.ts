/**
 * Export document model (export wave): the data-driven shape every Visits /
 * Reports export renders from. Cells are PRE-FORMATTED plain strings (the
 * pages build them with the very same formatters the on-screen tables use),
 * so the export pipeline never re-derives money/date presentation and the
 * paper matches the screen value-for-value.
 *
 * `pages` (the PDF pagination plan) is expressed over the SAME model: a
 * plan segment references a block by index plus a row slice — the document
 * component renders either the FLAT form (print path: native browser
 * pagination) or the pre-sliced page sections (PDF path: one capture per
 * page, whole rows only, repeated thead).
 */

export interface ExportColumn {
  key: string;
  /** Header cell text (same i18n key the on-screen table uses). */
  header: string;
  /** Numeric/money columns align to the inline-end with tabular digits. */
  numeric?: boolean;
}

/** One table block — rows are cell-string arrays aligned to `columns`. */
export interface ExportTableBlock {
  kind: 'table';
  /** Optional block heading above the table (report section title). */
  caption?: string;
  columns: ExportColumn[];
  rows: string[][];
  /** Rendered as a single spanning cell when `rows` is empty. */
  emptyText?: string;
}

/** One label/value summary block (the on-screen KPI dl lists). */
export interface ExportKvBlock {
  kind: 'kv';
  caption?: string;
  entries: Array<[label: string, value: string]>;
  /** Optional small note under the entries (axis notes). */
  note?: string;
}

export type ExportBlock = ExportTableBlock | ExportKvBlock;

export interface ExportPayload {
  dir: 'rtl' | 'ltr';
  title: string;
  meta: string[];
  blocks: ExportBlock[];
}

/** PDF-path pagination plan (built by lib/print-pdf.ts from the flat DOM). */
export interface ExportTableSegment {
  kind: 'table';
  blockIndex: number;
  fromRow: number;
  rowCount: number;
  /** Caption shows only on the table's FIRST segment. */
  showCaption: boolean;
  /** Fixed pixel widths (pass-1 measurement) shared by every page table. */
  columnWidths: number[];
}

export interface ExportKvSegment {
  kind: 'kv';
  blockIndex: number;
}

export type ExportSegment = ExportTableSegment | ExportKvSegment;

export interface ExportPagePlan {
  /** Doc header (title + meta) renders on the first page only. */
  withHeader: boolean;
  segments: ExportSegment[];
}
