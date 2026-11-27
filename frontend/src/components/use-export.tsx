import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ExportDocument } from './ExportDocument';
import { captureExportPagesToPdf, paginateExportDoc, printExportRoot } from '../lib/print-pdf';
import type { ExportPagePlan, ExportPayload } from '../lib/export-doc';

/**
 * useExportActions (export wave): one orchestration for every Visits /
 * Reports export pair. The flow is deliberately sequential so the paper is a
 * faithful snapshot of the click:
 *
 *   build() → payload            (fetch ALL matching rows / reuse loaded data)
 *   flushSync mount (FLAT)       (deterministic DOM before any measurement)
 *   paginate → flushSync mount (PAGED) — the shared pre-sliced page plan
 *   print  → the browser prints those very sections, one A4 sheet each
 *   pdf    → capture each section → unmount
 *
 * Print and PDF are therefore slices of ONE document (same plan, same
 * component) — the printed sheets and the downloaded file cannot drift.
 *
 * The export document is mounted ONLY between the click and the end of the
 * operation; `flushSync` is legal here (async continuation of an event
 * handler, never during render) and guarantees the DOM exists before
 * measurement/capture continues.
 */

export interface UseExportActionsOptions {
  /** DOM id of the portaled export root (pages reference it for capture). */
  rootId: string;
  /** Download filename without the .pdf extension. */
  filename: string;
  /** Gathers the data and returns the payload for THIS click. */
  build: () => Promise<ExportPayload>;
}

export interface ExportActions {
  /** The export document to render inside the page tree (or null). */
  element: React.JSX.Element | null;
  /** True while an export operation is running. */
  busy: boolean;
  print: () => void;
  downloadPdf: () => void;
}

export function useExportActions({ rootId, filename, build }: UseExportActionsOptions): ExportActions {
  const [payload, setPayload] = useState<ExportPayload | null>(null);
  const [pages, setPages] = useState<ExportPagePlan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const run = useCallback(
    async (mode: 'print' | 'pdf'): Promise<void> => {
      if (running.current) {
        return;
      }
      running.current = true;
      setBusy(true);
      try {
        const doc = await build();
        flushSync(() => {
          setPayload(doc);
          setPages(null);
        });
        // BOTH modes slice the document the SAME way: measure the flat form
        // once and render the shared plan (.lms-export__page sections) — so
        // the printed sheets and the PDF pages are the very same slices, row
        // by row, with repeated table heads, never cut mid-text.
        const plan = await paginateExportDoc(rootId);
        flushSync(() => setPages(plan));
        if (mode === 'print') {
          await printExportRoot(rootId);
        } else {
          await captureExportPagesToPdf(rootId, filename);
        }
      } catch (error) {
        // A failed export must never leave a half-mounted document behind.
        console.error('[export] operation failed', error);
      } finally {
        flushSync(() => {
          setPayload(null);
          setPages(null);
        });
        setBusy(false);
        running.current = false;
      }
    },
    [build, filename, rootId],
  );

  const element =
    payload === null ? null : <ExportDocument rootId={rootId} payload={payload} pages={pages} />;

  return {
    element,
    busy,
    print: () => void run('print'),
    downloadPdf: () => void run('pdf'),
  };
}
