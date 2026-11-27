import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ExportBlock, ExportPayload, ExportPagePlan, ExportSegment } from '../lib/export-doc';
import './export.css';

/**
 * ExportDocument (export wave): the off-screen paper view behind the Visits /
 * Reports «تنزيل PDF» + «طباعة» pair. Mounts ON DEMAND only — a page keeps it
 * unmounted except between the export click and the end of the operation —
 * so live-page row counts and axe scans never see a second copy of the data.
 *
 * Two renderings of the same payload:
 * - FLAT (pages === null): header + blocks in one long document — the PRINT
 *   path, paginated natively by the browser (print.css repeats thead and
 *   keeps rows whole);
 * - PAGED: pre-sliced `.lms-export__page` sections (one per A4 page, whole
 *   rows, repeated thead, doc header on page 1) — the PDF path captures each
 *   section separately, so no row is ever cut mid-text.
 *
 * Screen parking: laid out at a fixed 1160px but shifted far off-screen
 * (html2canvas cannot capture display:none; it renders this box fine).
 * Colors are EXPLICIT light values — not theme tokens — so a dark-mode
 * screen still produces the same white paper.
 */

export interface ExportDocumentProps {
  rootId: string;
  payload: ExportPayload;
  pages: ExportPagePlan[] | null;
}

export function ExportDocument({ rootId, payload, pages }: ExportDocumentProps): React.JSX.Element {
  return createPortal(
    <div id={rootId} className="lms-export-root" dir={payload.dir} aria-hidden="true">
      {pages === null ? (
        <FlatDocument payload={payload} />
      ) : (
        pages.map((plan, pageIndex) => (
          <PagedDocument
            key={pageIndex}
            payload={payload}
            plan={plan}
            pageNumber={pageIndex + 1}
            totalPages={pages.length}
          />
        ))
      )}
    </div>,
    document.body,
  );
}

function DocHeader({ payload }: { payload: ExportPayload }): ReactNode {
  return (
    <header className="lms-export__header">
      <h1 className="lms-export__title">{payload.title}</h1>
      {payload.meta.map((line) => (
        <p key={line} className="lms-export__meta">
          {line}
        </p>
      ))}
    </header>
  );
}

function FlatDocument({ payload }: { payload: ExportPayload }): ReactNode {
  return (
    <div className="lms-export__doc">
      <DocHeader payload={payload} />
      {payload.blocks.map((block, index) => (
        <BlockView key={index} block={block} index={index} />
      ))}
    </div>
  );
}

function PagedDocument({
  payload,
  plan,
  pageNumber,
  totalPages,
}: {
  payload: ExportPayload;
  plan: ExportPagePlan;
  pageNumber: number;
  totalPages: number;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <section className="lms-export__page">
      {plan.withHeader ? <DocHeader payload={payload} /> : null}
      {plan.segments.map((segment, index) => (
        <SegmentView key={index} payload={payload} segment={segment} />
      ))}
      <p className="lms-export__page-foot">
        {t('exportDoc.pageOf', { page: pageNumber, total: totalPages })}
      </p>
    </section>
  );
}

function SegmentView({ payload, segment }: { payload: ExportPayload; segment: ExportSegment }): ReactNode {
  const block = payload.blocks[segment.blockIndex];
  if (block === undefined) {
    return null;
  }
  if (segment.kind === 'kv') {
    return <BlockView block={block} index={segment.blockIndex} />;
  }
  if (block.kind !== 'table') {
    return null;
  }
  return (
    <div className="lms-export__block" data-export-block={segment.blockIndex}>
      <TableView
        block={block}
        rows={block.rows.slice(segment.fromRow, segment.fromRow + segment.rowCount)}
        columnWidths={segment.columnWidths}
        showCaption={segment.showCaption}
      />
    </div>
  );
}

function BlockView({ block, index }: { block: ExportBlock; index: number }): ReactNode {
  return (
    <div className="lms-export__block" data-export-block={index} data-kind={block.kind}>
      {block.kind === 'table' ? (
        <TableView block={block} rows={block.rows} columnWidths={null} showCaption />
      ) : (
        <KvView block={block} />
      )}
    </div>
  );
}

function KvView({ block }: { block: Extract<ExportBlock, { kind: 'kv' }> }): ReactNode {
  return (
    <>
      {block.caption !== undefined ? <h2 className="lms-export__block-caption">{block.caption}</h2> : null}
      <dl className="lms-export__kv">
        {block.entries.map(([label, value]) => (
          <div key={label} className="lms-export__kv-row">
            <dt className="lms-export__kv-label">{label}</dt>
            <dd className="lms-export__kv-value">{value}</dd>
          </div>
        ))}
      </dl>
      {block.note !== undefined ? <p className="lms-export__note">{block.note}</p> : null}
    </>
  );
}

function TableView({
  block,
  rows,
  columnWidths,
  showCaption,
}: {
  block: Extract<ExportBlock, { kind: 'table' }>;
  rows: string[][];
  columnWidths: number[] | null;
  showCaption: boolean;
}): ReactNode {
  const fixed = columnWidths !== null;
  return (
    <>
      {showCaption && block.caption !== undefined ? (
        <h2 className="lms-export__block-caption">{block.caption}</h2>
      ) : null}
      <table className={fixed ? 'lms-export__table lms-export__table--fixed' : 'lms-export__table'}>
        {fixed ? (
          <colgroup>
            {columnWidths.map((width, index) => (
              <col key={index} style={{ width: `${width}px` }} />
            ))}
          </colgroup>
        ) : null}
        <thead>
          <tr>
            {block.columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={
                  column.numeric === true ? 'lms-export__th lms-export__cell--numeric' : 'lms-export__th'
                }
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="lms-export__row">
              <td className="lms-export__td" colSpan={block.columns.length}>
                {block.emptyText ?? ''}
              </td>
            </tr>
          ) : (
            rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="lms-export__row">
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={
                      block.columns[cellIndex]?.numeric === true
                        ? 'lms-export__td lms-export__cell--numeric'
                        : 'lms-export__td'
                    }
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </>
  );
}
