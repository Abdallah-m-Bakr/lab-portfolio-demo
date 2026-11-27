import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type { ExportPagePlan, ExportSegment } from './export-doc';

/**
 * Export pipeline (export wave, superseding the DR-74 fixed-slice capture):
 * the Visits / Reports «تنزيل PDF» + «طباعة» actions export a dedicated
 * off-screen document (components/ExportDocument.tsx) — NOT the live page —
 * so the snapshot can carry every row matching the current filters (the
 * on-screen table is one server page of it) plus an honest title.
 *
 * - `paginateExportDoc()` measures the FLAT document and returns a page plan:
 *   A4-portrait buckets of WHOLE rows (a row is never cut mid-text), each
 *   page repeating the table head, the doc header on page 1 only. Measurement
 *   runs after `document.fonts.ready`, under the print pipeline's exact
 *   inline styles (1159px width + zoom 0.6325) — a fractional zoom re-wraps
 *   some rows to more lines on paper, so a zoomless measure produced plans
 *   whose sections overflowed their sheet in print (a single-row spill page:
 *   the 9-vs-8 visit-report defect); column widths come from the flat table
 *   (unzoomed, rounded UP) and are re-applied as FIXED `<col>` widths on
 *   every page table so pass-2 geometry cannot drift from what was measured.
 * - `captureExportPagesToPdf()` rasterizes each `.lms-export__page` section
 *   separately (one html2canvas call per page) onto its own A4 PDF page —
 *   per-page captures also stay far below the browser's max-canvas limits
 *   that a single giant capture of a long table would hit.
 * - `printExportRoot()` prints the SAME PAGED sections: `use-export` renders
 *   the shared plan for both modes, and print.css maps each section to one
 *   A4 sheet at the PDF's own scale — so paper and PDF are slices of one
 *   document by construction.
 */

/** A4 portrait geometry shared by the measurement and the PDF writer. */
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const PAGE_MARGIN_MM = 8;
const CONTENT_WIDTH_MM = PAGE_WIDTH_MM - PAGE_MARGIN_MM * 2;
const CONTENT_HEIGHT_MM = PAGE_HEIGHT_MM - PAGE_MARGIN_MM * 2;

/** Fixed CSS width of the export root (export.css). */
const EXPORT_WIDTH_PX = 1160;
const PX_PER_MM = EXPORT_WIDTH_PX / CONTENT_WIDTH_MM;

/** Vertical reserves: page-number footer + rounding safety. The safety
 * cushion absorbs sub-pixel drift between the measurement pass and the
 * print pipeline: fractional zoom can shave/round a few px per row, so each
 * section must stay INSIDE one sheet for paper and PDF to carry the
 * identical slices. */
const FOOTER_RESERVE_PX = 26;
const SAFETY_PX = 96;
/** Gap between blocks/segments (export.css `.lms-export__block + …`). */
const SEGMENT_GAP_PX = 16;

/** Print-equivalent geometry for measuring (print.css must stay in sync):
 * paper lays the export root at 1159px (one px under 1160 — sub-pixel
 * overflow guard) with `zoom: 0.6325` (= 194mm printable / 1160px). Chrome
 * re-wraps some multi-word cell text under a fractional zoom — word and em
 * widths round differently at the scaled size — so measuring at zoom 1
 * under-counted those rows by one ~19px line and whole plan sections
 * overflowed their sheet in print (extra paper page with a single row, the
 * 9-vs-8 medium-report defect). Measuring under the SAME inline styles makes
 * the plan's row heights the print-true ones; the download capture then
 * renders the identical slices slightly SHORTER (same rows per page, extra
 * bottom whitespace) — never longer, so parity holds in both directions. */
const PRINT_MEASURE_WIDTH_PX = 1159;
const PRINT_MEASURE_ZOOM = 0.6325;

function usablePageHeightPx(): number {
  return Math.floor(CONTENT_HEIGHT_MM * PX_PER_MM) - FOOTER_RESERVE_PX - SAFETY_PX;
}

function mustFind<T extends Element>(root: ParentNode, selector: string, what: string): T {
  const element = root.querySelector(selector);
  if (element === null) {
    throw new Error(`Export document is missing ${what} (${selector})`);
  }
  return element as T;
}

/** Layout-space height of a measured element: rect is expressed in the
 * zoomed (paper-size) layout px, while margins stay in computed root px —
 * both divided/unzoomed consistently to root px for the plan arithmetic. */
function elementHeight(element: Element, scale: number): number {
  const style = window.getComputedStyle(element);
  const margin = Number.parseFloat(style.marginBlockStart) + Number.parseFloat(style.marginBlockEnd);
  return element.getBoundingClientRect().height / scale + (Number.isFinite(margin) ? margin : 0);
}

/** Column widths of a laid-out table, unzoomed and rounded UP so nothing
 * re-wraps when they are re-applied as fixed `<col>` widths. */
function columnWidths(table: HTMLTableElement, scale: number): number[] {
  return Array.from(table.querySelectorAll('thead th')).map((cell) =>
    Math.ceil(cell.getBoundingClientRect().width / scale),
  );
}

/**
 * Measures the flat export document and computes the A4 page plan: whole-row
 * buckets, thead repeated on every table segment, doc header on page 1.
 * Blocks that are not tables (label/value summaries) never split.
 */
export async function paginateExportDoc(rootId: string): Promise<ExportPagePlan[]> {
  const root = document.getElementById(rootId);
  if (root === null) {
    throw new Error(`Export root #${rootId} not found`);
  }
  await document.fonts.ready;

  // Measure under the print pipeline's exact inline styles (rationale in the
  // constant's doc comment). Restored in `finally` so neither the rendered
  // export document nor the download capture inherits the paper scale.
  const previousInlineSize = root.style.inlineSize;
  const previousZoom = root.style.zoom;
  root.style.inlineSize = `${PRINT_MEASURE_WIDTH_PX}px`;
  root.style.zoom = `${PRINT_MEASURE_ZOOM}`;

  try {
    // The real scale Chrome is laying out with: equal to PRINT_MEASURE_ZOOM
    // where `zoom` is honoured, 1 where it is not (the inline zoom is then a
    // no-op and rect reads are already root-px) — read back from the geometry
    // itself instead of trusting the constant.
    const scale = root.getBoundingClientRect().width / PRINT_MEASURE_WIDTH_PX || 1;

    const usable = usablePageHeightPx();
    const pages: ExportPagePlan[] = [];
    let current: ExportSegment[] = [];
    let used = 0;
    let headerPending = true;

    const header = root.querySelector('.lms-export__header');
    const headerHeight = header !== null ? elementHeight(header, scale) : 0;

    const closePage = (): void => {
      if (current.length > 0) {
        pages.push({ withHeader: headerPending && pages.length === 0, segments: current });
      }
      current = [];
      used = 0;
      headerPending = false;
    };

    if (header !== null) {
      used = headerHeight;
    }

    const blocks = Array.from(root.querySelectorAll('[data-export-block]'));
    for (const block of blocks) {
      const index = Number(block.getAttribute('data-export-block'));
      if (block.getAttribute('data-kind') === 'kv') {
        const height = elementHeight(block, scale);
        const need = current.length > 0 ? SEGMENT_GAP_PX + height : height;
        if (used + need > usable && current.length > 0) {
          closePage();
        }
        current.push({ kind: 'kv', blockIndex: index });
        used += current.length > 1 ? SEGMENT_GAP_PX + height : height;
        continue;
      }

      const table = mustFind<HTMLTableElement>(block, 'table', 'table');
      const caption = block.querySelector('.lms-export__block-caption');
      const thead = mustFind(table, 'thead', 'thead');
      const captionHeight = caption !== null ? elementHeight(caption, scale) : 0;
      const theadHeight = elementHeight(thead, scale);
      const widths = columnWidths(table, scale);
      const rowElements = Array.from(table.querySelectorAll('tbody tr'));
      const rowHeights = rowElements.map((row) => row.getBoundingClientRect().height / scale);

      let placed = 0;
      let firstSegment = true;
      while (placed < rowElements.length) {
        const headHeight = (firstSegment ? captionHeight : 0) + theadHeight;
        const gap = current.length > 0 ? SEGMENT_GAP_PX : 0;
        const available = usable - used - gap - headHeight;

        let acc = 0;
        let count = 0;
        while (placed + count < rowElements.length) {
          const nextHeight = rowHeights[placed + count];
          if (nextHeight === undefined || acc + nextHeight > available) {
            break;
          }
          acc += nextHeight;
          count += 1;
        }
        if (count === 0) {
          if (current.length > 0 || used > 0) {
            // Even one row does not fit the remaining space — retry from a
            // fresh page (an oversized row then renders alone, see below).
            closePage();
            continue;
          }
          // Fresh page and still no fit: an oversized single row gets a page
          // of its own rather than being silently dropped.
          count = 1;
        }
        current.push({
          kind: 'table',
          blockIndex: index,
          fromRow: placed,
          rowCount: count,
          showCaption: firstSegment && caption !== null,
          columnWidths: widths,
        });
        used += gap + headHeight + acc;
        placed += count;
        firstSegment = false;
        if (placed < rowElements.length && used >= usable) {
          closePage();
        }
      }
    }
    closePage();

    if (pages.length === 0) {
      pages.push({ withHeader: true, segments: [] });
    }
    return pages;
  } finally {
    root.style.inlineSize = previousInlineSize;
    root.style.zoom = previousZoom;
  }
}

/** Rasterizes each `.lms-export__page` section onto its own A4 PDF page. */
export async function captureExportPagesToPdf(rootId: string, filename: string): Promise<void> {
  const root = document.getElementById(rootId);
  if (root === null) {
    throw new Error(`Export root #${rootId} not found`);
  }
  const sections = Array.from(root.querySelectorAll('.lms-export__page'));
  if (sections.length === 0) {
    throw new Error('No export pages rendered');
  }

  // compress:true keeps the PDF byte stream deflated — a whole-set export
  // (dozens of rasterized A4 pages) must stay far below the JS string-length
  // ceiling that plain PNG data URLs can breach at save() time.
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  for (let index = 0; index < sections.length; index += 1) {
    const canvas = await html2canvas(sections[index] as HTMLElement, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
    });
    // Full content width; an oversized row page scales down proportionally
    // (never stretched) to stay inside one A4 sheet. JPEG (white-backed)
    // keeps per-page bytes an order of magnitude below PNG at the same
    // scale-2 sharpness for text on white.
    let widthMm = CONTENT_WIDTH_MM;
    let heightMm = (canvas.height / canvas.width) * CONTENT_WIDTH_MM;
    if (heightMm > CONTENT_HEIGHT_MM) {
      const scale = CONTENT_HEIGHT_MM / heightMm;
      widthMm *= scale;
      heightMm = CONTENT_HEIGHT_MM;
    }
    const offsetMm = (CONTENT_WIDTH_MM - widthMm) / 2;
    if (index > 0) {
      pdf.addPage();
    }
    pdf.addImage(
      canvas.toDataURL('image/jpeg', 0.92),
      'JPEG',
      PAGE_MARGIN_MM + offsetMm,
      PAGE_MARGIN_MM,
      widthMm,
      heightMm,
    );
  }
  pdf.save(`${filename}.pdf`);
}

/**
 * Prints the PAGED export document: adds `lms-export-printing` to <html> so
 * print.css shows the export root as the only visible content — each
 * rendered `.lms-export__page` section is its own A4 sheet (print.css scales
 * the measured document by the exact PDF factor), so the printed pages are
 * the same slices the PDF path captures. Hands the page to the browser print
 * pipeline, then cleans up. Cleanup runs from `afterprint` OR a timeout —
 * idempotent — because a stubbed window.print() (headless e2e) never fires
 * afterprint.
 */
export async function printExportRoot(rootId: string): Promise<void> {
  const root = document.getElementById(rootId);
  if (root === null) {
    throw new Error(`Export root #${rootId} not found`);
  }
  await document.fonts.ready;

  const html = document.documentElement;
  html.classList.add('lms-export-printing');
  let cleaned = false;
  const cleanup = (): void => {
    if (!cleaned) {
      cleaned = true;
      html.classList.remove('lms-export-printing');
    }
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  // window.print() BLOCKS the renderer until the dialog closes (timers queue
  // behind it), so this fallback can only fire after the print pipeline is
  // done with the document — and it doubles as the only cleanup path when
  // print is stubbed (headless e2e never fires afterprint).
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, 3_000);
    window.addEventListener(
      'afterprint',
      () => {
        window.clearTimeout(timer);
        cleanup();
        resolve();
      },
      { once: true },
    );
  });
}
