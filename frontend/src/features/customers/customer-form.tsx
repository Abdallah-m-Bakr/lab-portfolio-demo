import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input, useDialogEscape, useDialogFocus } from '../../components';
import {
  createCustomer,
  updateCustomer,
  type CustomerEnvelope,
  type CustomerRecord,
  type CustomerWarning,
} from '../../api/customers';
import { describeApiError } from '../../api/errorMapping';
import i18nInstance from '../../i18n';
import { validateEgyptianPhone, validatePersonName } from '../../lib/validation';
import { ApiError } from '../../api/client';
import { formatCustomerWarnings } from './duplicate-warning';

/**
 * Customer create/edit dialog (Phase 05, FR-CUST-001..005).
 * - create: POST /customers; edit: PATCH sends ONLY the changed fields;
 * - validation envelopes map per-field keys into the named inputs;
 * - any other envelope error shows inside the dialog (never a raw code);
 * - submitted values stay in state on failure — the user's data is preserved;
 * - FR-CUST-005: a successful save with duplicate-phone warnings keeps the
 *   dialog open with a status line; the primary action swaps to a localized
 *   "close" that then reports the saved record to the caller.
 */

export interface CustomerFormDialogProps {
  /** Edit target; when present the dialog edits instead of creates. */
  customer?: CustomerRecord;
  open: boolean;
  title: string;
  submitLabel: string;
  savingLabel: string;
  nameFieldLabel: string;
  phoneFieldLabel: string;
  cancelLabel: string;
  requiredMark: string;
  /** FR-CUST-005 advisory template with an {{names}} slot (duplicates). */
  duplicateWarningTemplate: string;
  /** Fallback advisory template with an {{keys}} slot (unknown codes). */
  otherWarningTemplate: string;
  /** Locale separator to join duplicate customer names. */
  namesSeparator: string;
  /** Localized label for the post-save close action. */
  closeLabel: string;
  onCancel: () => void;
  /** Runs after a successful create or update with the resulting record. */
  onSuccess: (record: CustomerRecord) => void;
}

interface FormErrors {
  name?: string;
  phone?: string;
  form?: string;
}

const FIELD_MAP: Record<string, 'name' | 'phone'> = {
  name: 'name',
  phone: 'phone',
};

export function CustomerFormDialog(props: CustomerFormDialogProps): React.JSX.Element | null {
  const {
    customer,
    open,
    title,
    submitLabel,
    savingLabel,
    nameFieldLabel,
    phoneFieldLabel,
    cancelLabel,
    requiredMark,
    duplicateWarningTemplate,
    otherWarningTemplate,
    namesSeparator,
    closeLabel,
    onCancel,
    onSuccess,
  } = props;

  const titleId = useId();
  const errorId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  /** Live-validation lines (DR-71): immediate rules while typing, the full
   * rule on blur; cleared the moment the value becomes valid. */
  const [liveName, setLiveName] = useState<string | undefined>(undefined);
  const [livePhone, setLivePhone] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [savedWarnings, setSavedWarnings] = useState<string[]>([]);
  const [savedRecord, setSavedRecord] = useState<CustomerRecord | undefined>(undefined);

  useEffect(() => {
    if (open) {
      setName(customer?.name ?? '');
      setPhone(customer?.phone ?? '');
      setErrors({});
      setSaving(false);
      setSavedWarnings([]);
      setSavedRecord(undefined);
    }
  }, [open, customer]);

  // Esc cancels (no request) while idle; ignored while a save is in flight
  // (Phase 08 A-08: the established Esc=cancel dialog contract applied here).
  useDialogEscape({ open, onCancel, guarded: saving });
  // Focus contract (Phase 08 A-14): first focusable gets focus on open, Tab
  // wraps inside the dialog, focus returns to the opener on close.
  useDialogFocus({ open, dialogRef });

  if (!open) {
    return null;
  }

  // ---- live validation (QA6 DR-71): typing = immediate-only rules; blur =
  // full rule; a valid value ALWAYS clears its own line ----
  const runNameRule = (value: string, strict: boolean): void => {
    const key = validatePersonName(value, true);
    setLiveName(
      strict || key === 'validation.nameStartsDigit' || key === 'validation.nameNeedsLetter'
        ? key === undefined
          ? undefined
          : i18nInstance.t(key)
        : undefined,
    );
  };
  const runPhoneRule = (value: string, strict: boolean): void => {
    const key = validateEgyptianPhone(value, strict);
    setLivePhone(key === undefined ? undefined : i18nInstance.t(key));
  };

  /** FR-CUST-005 (DR-03): warnings ride a 2xx — surface them, never reject. */
  const finishWithEnvelope = (envelope: CustomerEnvelope): void => {
    const warnings: CustomerWarning[] = envelope.warnings ?? [];
    if (warnings.length === 0) {
      onSuccess(envelope.data);
      return;
    }
    setSavedWarnings(
      formatCustomerWarnings(warnings, duplicateWarningTemplate, otherWarningTemplate, namesSeparator),
    );
    setSavedRecord(envelope.data);
  };

  const submit = async (): Promise<void> => {
    // Strict live rules first: an invalid field blocks the send (the server
    // re-enforces everything — this is UX, not the authority).
    const nameKey = validatePersonName(name, true);
    const phoneKey = validateEgyptianPhone(phone, true);
    if (nameKey !== undefined || phoneKey !== undefined) {
      setErrors({
        ...(nameKey !== undefined ? { name: i18nInstance.t(nameKey) } : {}),
        ...(phoneKey !== undefined ? { phone: i18nInstance.t(phoneKey) } : {}),
      });
      setLiveName(nameKey === undefined ? undefined : i18nInstance.t(nameKey));
      setLivePhone(phoneKey === undefined ? undefined : i18nInstance.t(phoneKey));
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      if (customer === undefined) {
        const envelope = await createCustomer({ name, phone });
        finishWithEnvelope(envelope);
      } else {
        const patch: Partial<{ name: string; phone: string }> = {};
        if (name !== customer.name) {
          patch.name = name;
        }
        if (phone !== customer.phone) {
          patch.phone = phone;
        }
        if (Object.keys(patch).length === 0) {
          onCancel(); // nothing changed — close without a request
          return;
        }
        const envelope = await updateCustomer(customer.id, patch);
        finishWithEnvelope(envelope);
      }
    } catch (error) {
      const localized = describeApiError(error);
      if (error instanceof ApiError && (error.fieldErrors?.length ?? 0) > 0) {
        const next: FormErrors = {};
        for (const item of error.fieldErrors ?? []) {
          const mapped = FIELD_MAP[item.field];
          if (mapped !== undefined && next[mapped] === undefined) {
            next[mapped] =
              localized.fieldErrors.find((view) => view.field === item.field)?.message ?? localized.message;
          }
        }
        setErrors(next);
      } else {
        setErrors({ form: localized.message });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleOverlayClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && !saving) {
      if (savedRecord !== undefined) {
        onSuccess(savedRecord);
      } else {
        onCancel();
      }
    }
  };

  return (
    <div className="lms-dialog__overlay" role="presentation" onClick={handleOverlayClick}>
      <div className="lms-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef}>
        <h2 id={titleId} className="lms-dialog__title">
          {title}
        </h2>
        <form
          className="lms-dialog__body"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {/* the identity pair shares one responsive row on wide screens */}
          <div className="lms-form-grid">
            <Input
              label={nameFieldLabel}
              value={name}
              error={errors.name ?? liveName}
              disabled={savedRecord !== undefined}
              onChange={(event) => {
                setName(event.target.value);
                runNameRule(event.target.value, false);
              }}
              onBlur={(event) => runNameRule(event.target.value, true)}
              maxLength={255}
              required={true}
              srLabel={requiredMark}
            />
            <Input
              label={phoneFieldLabel}
              value={phone}
              error={errors.phone ?? livePhone}
              disabled={savedRecord !== undefined}
              onChange={(event) => {
                setPhone(event.target.value);
                runPhoneRule(event.target.value, false);
              }}
              onBlur={(event) => runPhoneRule(event.target.value, true)}
              inputMode="tel"
              required={true}
              srLabel={requiredMark}
            />
          </div>
          {savedWarnings.length > 0 ? (
            <div
              role="status"
              style={{
                margin: 0,
                paddingInlineStart: '8px',
                borderInlineStart: '3px solid var(--color-secondary)',
              }}
            >
              {savedWarnings.map((line, index) => (
                <p key={index} style={{ margin: 0 }}>
                  {line}
                </p>
              ))}
            </div>
          ) : null}
          {errors.form !== undefined ? (
            <p id={errorId} role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
              {errors.form}
            </p>
          ) : null}
          <div className="lms-dialog__actions">
            {savedRecord === undefined ? (
              <Button type="submit" variant="primary" size="md" loading={saving} loadingLabel={savingLabel}>
                {submitLabel}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={saving}
              onClick={savedRecord !== undefined ? () => onSuccess(savedRecord) : onCancel}
            >
              {savedRecord !== undefined ? closeLabel : cancelLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
