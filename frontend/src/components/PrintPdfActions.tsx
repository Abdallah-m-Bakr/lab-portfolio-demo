import { useTranslation } from 'react-i18next';
import { Button } from './Button';

/**
 * Print + Download-PDF action pair (QA6 operator additions, DR-74; export
 * wave rework): TWO genuinely independent controls side by side. The owning
 * page wires them to `useExportActions` — Print hands the page's export
 * document to the browser pipeline; PDF builds a real paginated file and
 * downloads it directly (never opening the print dialog). Both act on the
 * CURRENT results with every matching row, never only the visible page.
 */
export interface PrintPdfActionsProps {
  /** True while the page's export operation is preparing/capturing. */
  busy?: boolean;
  onPrint: () => void;
  onDownloadPdf: () => void;
}

export function PrintPdfActions({
  busy = false,
  onPrint,
  onDownloadPdf,
}: PrintPdfActionsProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="lms-printpdf-actions lms-print-hide">
      <Button variant="outline" size="sm" disabled={busy} onClick={onPrint}>
        {t('button.print')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        loading={busy}
        loadingLabel={t('button.loading')}
        onClick={onDownloadPdf}
      >
        {t('button.downloadPdf')}
      </Button>
    </div>
  );
}
