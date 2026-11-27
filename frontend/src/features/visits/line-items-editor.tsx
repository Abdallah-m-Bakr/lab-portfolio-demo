import { Button, Input } from '../../components';

/**
 * Analysis line-items editor (Phase 05, FR-ANALYSIS-001 + wave DR-53): rows
 * of (name, optional price). Each row is removable while at least one stays.
 * The component is presentation-only — rows live in the caller's state, so a
 * failed submit keeps every typed value (DR-09/DR-12 flow safety). An EMPTY
 * price is a deliberate unpriced item: it is sent as absent (`price` key
 * omitted), the server keeps it outside the derived total and counts it in
 * `unpricedItems` — the per-row server field errors (`lineItems.N.name|price`)
 * surface on their inputs; the price stays a TEXT field (the server is the
 * money validator; the client never reformats a money value).
 */

export interface EditorRow {
  name: string;
  price: string;
}

export interface LineItemsEditorProps {
  rows: EditorRow[];
  onChange: (next: EditorRow[]) => void;
  nameLabel: string;
  priceLabel: string;
  addItemLabel: string;
  removeItemLabel: string;
  /** Required-field sr-only note (localized, e.g. "مطلوب"). */
  requiredMark: string;
  /** Localized helper for the OPTIONAL price (e.g. "اتركه فارغًا لعنصر غير مسعّر"). */
  priceHelper?: string;
  /** Per-row keyed error text (field `lineItems.N.name|price`). */
  rowErrorFor?: (index: number, field: 'name' | 'price') => string | undefined;
  disabled?: boolean;
}

export function LineItemsEditor(props: LineItemsEditorProps): React.JSX.Element {
  const {
    rows,
    onChange,
    nameLabel,
    priceLabel,
    addItemLabel,
    removeItemLabel,
    requiredMark,
    priceHelper,
    rowErrorFor,
    disabled = false,
  } = props;

  const setRow = (index: number, field: keyof EditorRow, value: string): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));
  };

  const removeRow = (index: number): void => {
    const next = rows.filter((_row, rowIndex) => rowIndex !== index);
    if (next.length > 0) {
      onChange(next);
    }
  };

  return (
    <div className="lms-visit-editor">
      {rows.map((row, index) => (
        <div key={index} className="lms-visit-editor__row">
          <Input
            label={`${nameLabel} ${index + 1}`}
            value={row.name}
            disabled={disabled}
            error={rowErrorFor?.(index, 'name') ?? undefined}
            required={true}
            srLabel={requiredMark}
            onChange={(event) => setRow(index, 'name', event.target.value)}
          />
          <Input
            label={`${priceLabel} ${index + 1}`}
            value={row.price}
            disabled={disabled}
            helper={priceHelper}
            error={rowErrorFor?.(index, 'price') ?? undefined}
            required={false}
            inputMode="decimal"
            onChange={(event) => setRow(index, 'price', event.target.value)}
          />
          {rows.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={removeItemLabel}
              disabled={disabled}
              onClick={() => removeRow(index)}
            >
              {removeItemLabel}
            </Button>
          ) : null}
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => {
          onChange([...rows, { name: '', price: '' }]);
        }}
      >
        {addItemLabel}
      </Button>
    </div>
  );
}
