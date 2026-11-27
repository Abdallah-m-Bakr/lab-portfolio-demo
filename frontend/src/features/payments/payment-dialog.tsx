import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Input, Select, useDialogEscape } from '../../components';
import { createPaymentMethod, listPaymentMethods, type PaymentMethodRecord } from '../../api/paymentMethods';
import { ApiError } from '../../api/client';
import { describeApiError } from '../../api/errorMapping';
import { newClientRequestId } from '../../lib/requestIds';
import { toIsoInstantFromLocal, toNativeDateTimeValue } from '../../lib/date';
import { MONEY_PATTERN, moneyToScaledInt, validateMoneyAmount } from '../../lib/validation';
import './payments.css';

/**
 * Payment form dialog (Phase 06 — FR-PAY-001/005 + A-01..A-05, mixed per
 * completion DR-68/DR-69):
 * - amount: exact 2-decimal DR-14 string, `> 0`; a client HINT checks ≤ the
 *   server-computed outstanding using exact scaled-BigInt comparison — the
 *   server stays the sole authority (PAYMENT_EXCEEDS_BALANCE carries maxAllowed);
 * - SINGLE mode (legacy contract): one amount + one method + paidAt;
 * - MIXED mode (create only): the amount is the TRANSACTION TOTAL split across
 *   1..10 method portions — the client requires Σ portions == amount EXACTLY
 *   (scaled-BigInt, no float) before enabling submit; every portion needs a
 *   positive amount on a real method; the server re-enforces everything and
 *   writes all rows atomically;
 * - paidAt: defaults to now, editable; a future instant is blocked locally;
 * - method: a Select over the operator-extensible reference set (DR-07 rev),
 *   with the inline "Add Payment Method" action of FR-PAY-003;
 * - every create submission carries a `clientRequestId` generated once per
 *   dialog-open and KEPT across failed retries (DR-69): a retried submit
 *   replays the ORIGINAL result instead of charging twice; submit is
 *   double-click-safe (disabled while in flight); requests fire ONLY from the
 *   confirm path (Esc/overlay/cancel never send anything). EDIT stays a
 *   single-row mutation of one historical payment — history is never reshaped.
 */

/** Screen-reader/text money bounds scaled to cents WITHOUT any float math.
 * (Canonical implementation lives in lib/validation — re-exported here for
 * the existing `features/payments` import surface.) */
export { moneyToScaledInt };

const NATIVE_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const MAX_PORTIONS = 10;

export interface PaymentSubmitInput {
  amount: string;
  methodCode?: string;
  paidAt?: string;
  /** Mixed path (completion DR-68): present ⇒ the mixed submission. */
  splits?: Array<{ amount: string; methodCode: string; paidAt?: string }>;
  /** Completion DR-69: idempotency key for the whole submission. */
  clientRequestId?: string;
}

/** Minimal payment shape the dialog needs (visit aggregate + mutation rows). */
export interface PaymentDialogPayment {
  id: string;
  amount: string;
  paidAt: string;
  methodCode: string;
  methodName: string;
}

interface PortionDraft {
  amount: string;
  methodCode: string;
}

const EMPTY_PORTION: PortionDraft = { amount: '', methodCode: '' };

export interface PaymentDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** Server-computed outstanding of the visit (create validity hint). */
  outstanding: string;
  /** The payment being edited (edit mode only). */
  payment?: PaymentDialogPayment;
  onClose: () => void;
  onSubmit: (input: PaymentSubmitInput) => Promise<void>;
}

export function PaymentDialog({
  open,
  mode,
  outstanding,
  payment,
  onClose,
  onSubmit,
}: PaymentDialogProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const methodsQuery = useQuery({
    queryKey: ['payment-methods'],
    queryFn: listPaymentMethods,
    enabled: open,
  });
  const methods: PaymentMethodRecord[] = useMemo(() => methodsQuery.data?.data ?? [], [methodsQuery.data]);

  const [mixed, setMixed] = useState(false);
  const [amount, setAmount] = useState('');
  const [methodCode, setMethodCode] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [portions, setPortions] = useState<PortionDraft[]>([{ ...EMPTY_PORTION }]);
  const [amountError, setAmountError] = useState<string | undefined>(undefined);
  const [methodError, setMethodError] = useState<string | undefined>(undefined);
  const [paidAtError, setPaidAtError] = useState<string | undefined>(undefined);
  const [portionErrors, setPortionErrors] = useState<
    Record<number, { amount?: string; methodCode?: string }>
  >({});
  const [splitError, setSplitError] = useState<string | undefined>(undefined);
  const [dialogError, setDialogError] = useState<string | undefined>(undefined);
  // Live lines (QA6 DR-71): hard-invalid chars show while typing; the full
  // shape/positivity rule stays on submit (implemented in submit()).
  const [amountLive, setAmountLive] = useState<string | undefined>(undefined);
  const [portionLive, setPortionLive] = useState<Record<number, string | undefined>>({});
  const [saving, setSaving] = useState(false);
  // DR-69: one idempotency key per dialog-open, kept across failed retries of
  // the same intent (regenerated only after a key-shape rejection).
  const [clientRequestId, setClientRequestId] = useState<string>('');

  // Add-method inline form (FR-PAY-003).
  const [methodName, setMethodName] = useState('');
  const [methodNameError, setMethodNameError] = useState<string | undefined>(undefined);
  const [addingMethod, setAddingMethod] = useState(false);

  // Esc cancels (no request) while idle; ignored while a save/add is in flight.
  useDialogEscape({
    open,
    onCancel: onClose,
    guarded: saving || addingMethod,
  });

  const editDefaultsKey = `${payment?.id ?? ''}:${open ? '1' : '0'}`;
  useEffect(() => {
    if (!open) {
      return;
    }
    setMixed(false);
    setAmount(mode === 'edit' && payment !== undefined ? payment.amount : '');
    setMethodCode(mode === 'edit' && payment !== undefined ? payment.methodCode : '');
    setPaidAt(
      mode === 'edit' && payment !== undefined
        ? toNativeDateTimeValue(payment.paidAt)
        : toNativeDateTimeValue(new Date()),
    );
    setPortions([{ ...EMPTY_PORTION }]);
    setAmountError(undefined);
    setMethodError(undefined);
    setPaidAtError(undefined);
    setPortionErrors({});
    setPortionLive({});
    setAmountLive(undefined);
    setSplitError(undefined);
    setDialogError(undefined);
    setMethodName('');
    setMethodNameError(undefined);
    setClientRequestId(newClientRequestId());
  }, [editDefaultsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- reset on open/payment switch

  const methodOptions = useMemo(
    () => [
      { value: '', label: t('payments.dialog.methodPlaceholder') },
      ...methods.map((method) => ({ value: method.code, label: method.name })),
    ],
    [methods, t],
  );

  /** Live allocation remainder for the mixed mode (scaled BigInt, no float). */
  const remainingToAllocate = useMemo<bigint | null>(() => {
    if (!mixed || !MONEY_PATTERN.test(amount)) {
      return null;
    }
    let sum = 0n;
    for (const portion of portions) {
      if (!MONEY_PATTERN.test(portion.amount)) {
        return null; // an invalid portion hides the live counter (validation reports it)
      }
      sum += moneyToScaledInt(portion.amount);
    }
    return moneyToScaledInt(amount) - sum;
  }, [mixed, amount, portions]);

  if (!open) {
    return null;
  }

  const addMethod = async (): Promise<void> => {
    const name = methodName.trim();
    if (name === '') {
      setMethodNameError(t('payments.dialog.nameRequired'));
      return;
    }
    if (name.length > 64) {
      setMethodNameError(t('payments.dialog.nameLength'));
      return;
    }
    setMethodNameError(undefined);
    setAddingMethod(true);
    try {
      const created = await createPaymentMethod(name);
      await queryClient.invalidateQueries({ queryKey: ['payment-methods'] });
      if (mixed) {
        // Pre-select into the LAST portion (the one most likely waiting).
        setPortions((prev) =>
          prev.map((portion, index) =>
            index === prev.length - 1 ? { ...portion, methodCode: created.data.code } : portion,
          ),
        );
      } else {
        setMethodCode(created.data.code);
      }
      setMethodName('');
    } catch (error) {
      setMethodNameError(describeApiError(error).message);
    } finally {
      setAddingMethod(false);
    }
  };

  const submit = async (): Promise<void> => {
    if (saving) {
      return;
    }
    // ---- client-side validation (the server re-enforces everything) ----
    let valid = true;
    setPortionErrors({});
    setSplitError(undefined);

    if (!MONEY_PATTERN.test(amount)) {
      setAmountError(t('payments.dialog.amountInvalid'));
      valid = false;
    } else if (moneyToScaledInt(amount) <= 0n) {
      setAmountError(t('api.PAYMENT_AMOUNT_NOT_POSITIVE'));
      valid = false;
    } else if (mode === 'create' && moneyToScaledInt(amount) > moneyToScaledInt(outstanding)) {
      // Client hint ≤ outstanding; the server reply (with maxAllowed) stays
      // the definitive localized rejection for concurrent races (FR-PAY-008).
      setAmountError(t('api.PAYMENT_EXCEEDS_BALANCE', { maxAllowed: outstanding }));
      valid = false;
    }

    const nextPortionErrors: Record<number, { amount?: string; methodCode?: string }> = {};
    let portionsSum = 0n;
    if (mixed) {
      portions.forEach((portion, index) => {
        const entry: { amount?: string; methodCode?: string } = {};
        if (!MONEY_PATTERN.test(portion.amount)) {
          entry.amount = t('payments.dialog.amountInvalid');
        } else if (moneyToScaledInt(portion.amount) <= 0n) {
          entry.amount = t('api.PAYMENT_AMOUNT_NOT_POSITIVE');
        } else {
          portionsSum += moneyToScaledInt(portion.amount);
        }
        if (portion.methodCode === '') {
          entry.methodCode = t('payments.dialog.methodRequired');
        }
        if (entry.amount !== undefined || entry.methodCode !== undefined) {
          nextPortionErrors[index] = entry;
          valid = false;
        }
      });
      // DR-68 exactness rule: Σ portions must equal the transaction amount.
      if (valid && MONEY_PATTERN.test(amount) && portionsSum !== moneyToScaledInt(amount)) {
        const remainingValue = moneyToScaledInt(amount) - portionsSum;
        const whole = remainingValue / 100n;
        const fraction = (remainingValue % 100n).toString().padStart(2, '0');
        setSplitError(t('payments.dialog.splitSumMismatch', { amount: `${whole}.${fraction}` }));
        valid = false;
      }
      setPortionErrors(nextPortionErrors);
    } else if (methodCode === '') {
      setMethodError(t('payments.dialog.methodRequired'));
      valid = false;
    }

    if (!NATIVE_DATETIME_PATTERN.test(paidAt)) {
      setPaidAtError(t('payments.dialog.paidAtInvalid'));
      valid = false;
    } else if (toIsoInstantFromLocal(paidAt) > new Date().toISOString()) {
      setPaidAtError(t('api.PAID_AT_FUTURE'));
      valid = false;
    }
    if (!valid) {
      return;
    }
    setSaving(true);
    setAmountError(undefined);
    setMethodError(undefined);
    setPaidAtError(undefined);
    setDialogError(undefined);
    const paidAtIso = toIsoInstantFromLocal(paidAt);
    try {
      await onSubmit(
        mixed
          ? {
              amount,
              paidAt: paidAtIso,
              splits: portions.map((portion) => ({ amount: portion.amount, methodCode: portion.methodCode })),
              clientRequestId,
            }
          : {
              amount,
              methodCode,
              paidAt: paidAtIso,
              clientRequestId,
            },
      );
      // Parent closes the dialog + invalidates the visit aggregate on success.
    } catch (error) {
      const localized = describeApiError(error);
      if (
        error instanceof ApiError &&
        (error.fieldErrors ?? []).some((item) => item.field === 'clientRequestId')
      ) {
        // DR-69: a key-shape rejection invalidates THIS key only; the next
        // attempt of the same intent gets a fresh one.
        setClientRequestId(newClientRequestId());
      }
      setDialogError(localized.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="lms-dialog__overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving && !addingMethod) {
          onClose();
        }
      }}
    >
      <div
        className="lms-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'create' ? t('payments.dialog.createTitle') : t('payments.dialog.editTitle')}
      >
        <h2 className="lms-dialog__title">
          {mode === 'create' ? t('payments.dialog.createTitle') : t('payments.dialog.editTitle')}
        </h2>
        <div className="lms-dialog__body">
          {mode === 'create' ? (
            <div className="lms-payment-mode" role="group" aria-label={t('payments.dialog.modeLabel')}>
              <button
                type="button"
                className={
                  !mixed
                    ? 'lms-period-picker__chip lms-period-picker__chip--active'
                    : 'lms-period-picker__chip'
                }
                aria-pressed={!mixed}
                onClick={() => {
                  setMixed(false);
                  setPortionErrors({});
                  setSplitError(undefined);
                }}
              >
                {t('payments.dialog.modeSingle')}
              </button>
              <button
                type="button"
                className={
                  mixed
                    ? 'lms-period-picker__chip lms-period-picker__chip--active'
                    : 'lms-period-picker__chip'
                }
                aria-pressed={mixed}
                onClick={() => {
                  setMixed(true);
                  setMethodError(undefined);
                }}
              >
                {t('payments.dialog.modeMixed')}
              </button>
            </div>
          ) : null}

          {/* Truthful method-list states (loaded/empty/failed) — visible in
           * both modes; the selects below carry only the method rows. */}
          {methodsQuery.isError ? (
            <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
              {t('payments.dialog.methodsLoadFailed')}
            </p>
          ) : !methodsQuery.isFetching && methodsQuery.isSuccess && methods.length === 0 ? (
            <p role="status" style={{ margin: 0 }}>
              {t('payments.dialog.methodsEmpty')}
            </p>
          ) : null}

          {mixed ? (
            <>
              {/* The transaction total + the shared instant (one paid instant
               * for the whole batch) — one responsive row (DR-65 grid). */}
              <div className="lms-form-grid">
                <Input
                  label={t('payments.dialog.amountLabel')}
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  error={amountError ?? amountLive}
                  helper={t('payments.dialog.outstandingHint', { amount: outstanding })}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    const key = validateMoneyAmount(event.target.value, {
                      strict: false,
                      positiveOnly: true,
                    });
                    setAmountLive(key === undefined ? undefined : t(key));
                  }}
                />
                <Input
                  label={t('payments.dialog.paidAtLabel')}
                  type="datetime-local"
                  value={paidAt}
                  error={paidAtError}
                  optionalMark={t('input.optionalMark')}
                  onChange={(event) => setPaidAt(event.target.value)}
                />
              </div>
              {portions.map((portion, index) => (
                <div className="lms-form-grid lms-payment-portion" key={index}>
                  <Input
                    label={t('payments.dialog.portionAmountLabel', { index: index + 1 })}
                    type="text"
                    inputMode="decimal"
                    value={portion.amount}
                    error={portionErrors[index]?.amount ?? portionLive[index]}
                    required={true}
                    srLabel={t('input.requiredMark')}
                    onChange={(event) => {
                      const key = validateMoneyAmount(event.target.value, {
                        strict: false,
                        positiveOnly: true,
                      });
                      setPortions((prev) =>
                        prev.map((item, i) => (i === index ? { ...item, amount: event.target.value } : item)),
                      );
                      setPortionLive((prev) => ({
                        ...prev,
                        [index]: key === undefined ? undefined : t(key),
                      }));
                    }}
                  />
                  <Select
                    label={t('payments.dialog.portionMethodLabel', { index: index + 1 })}
                    options={methodOptions}
                    value={portion.methodCode}
                    error={portionErrors[index]?.methodCode}
                    required={true}
                    srLabel={t('input.requiredMark')}
                    onChange={(event) =>
                      setPortions((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, methodCode: event.target.value } : item,
                        ),
                      )
                    }
                  />
                  {portions.length > 1 ? (
                    <Button
                      variant="outline"
                      size="md"
                      disabled={saving}
                      aria-label={t('payments.dialog.removePortion', { index: index + 1 })}
                      onClick={() => setPortions((prev) => prev.filter((_, i) => i !== index))}
                    >
                      ✕
                    </Button>
                  ) : null}
                </div>
              ))}
              <div className="lms-payment-mode__meta">
                {portions.length < MAX_PORTIONS ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={() => setPortions((prev) => [...prev, { ...EMPTY_PORTION }])}
                  >
                    {t('payments.dialog.addPortion')}
                  </Button>
                ) : null}
                {remainingToAllocate !== null ? (
                  <p
                    role="status"
                    style={{
                      margin: 0,
                      color:
                        remainingToAllocate === 0n ? 'var(--color-success, inherit)' : 'var(--color-warning)',
                      fontWeight: 600,
                    }}
                  >
                    {remainingToAllocate === 0n
                      ? t('payments.dialog.splitBalanced')
                      : t('payments.dialog.splitRemaining', {
                          amount: `${remainingToAllocate / 100n}.${(remainingToAllocate % 100n).toString().padStart(2, '0')}`,
                        })}
                  </p>
                ) : null}
              </div>
              {splitError !== undefined ? (
                <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                  {splitError}
                </p>
              ) : null}
            </>
          ) : (
            /* the three operational payment fields share one responsive row on
             * wide screens and stack on narrow ones (wave-2 layout review) */
            <div className="lms-form-grid">
              <Input
                label={t('payments.dialog.amountLabel')}
                type="text"
                inputMode="decimal"
                value={amount}
                error={amountError ?? amountLive}
                helper={
                  mode === 'create'
                    ? t('payments.dialog.outstandingHint', { amount: outstanding })
                    : undefined
                }
                required={mode === 'create'}
                srLabel={t('input.requiredMark')}
                onChange={(event) => {
                  setAmount(event.target.value);
                  const key = validateMoneyAmount(event.target.value, { strict: false, positiveOnly: true });
                  setAmountLive(key === undefined ? undefined : t(key));
                }}
              />
              <Select
                label={t('payments.dialog.methodLabel')}
                options={methodOptions}
                value={methodCode}
                error={methodError}
                required={mode === 'create'}
                srLabel={t('input.requiredMark')}
                onChange={(event) => setMethodCode(event.target.value)}
              />
              <Input
                label={t('payments.dialog.paidAtLabel')}
                type="datetime-local"
                value={paidAt}
                error={paidAtError}
                optionalMark={t('input.optionalMark')}
                onChange={(event) => setPaidAt(event.target.value)}
              />
            </div>
          )}
          {/* add-method is a secondary administrative affordance: visually
           * demoted to its own dashed block so the operational row stays
           * scannable (FR-PAY-003 kept in full) */}
          <div className="lms-payment-method__add">
            <Input
              label={t('payments.dialog.nameLabel')}
              type="text"
              value={methodName}
              error={methodNameError}
              helper={t('payments.dialog.nameHelper')}
              maxLength={64}
              required={true}
              srLabel={t('input.requiredMark')}
              onChange={(event) => setMethodName(event.target.value)}
            />
            <Button
              variant="secondary"
              size="sm"
              loading={addingMethod}
              loadingLabel={t('button.loading')}
              disabled={saving}
              onClick={() => void addMethod()}
            >
              {t('payments.dialog.addMethod')}
            </Button>
          </div>
          {dialogError !== undefined ? (
            <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
              {dialogError}
            </p>
          ) : null}
          <div className="lms-dialog__actions">
            <Button
              variant="primary"
              size="md"
              loading={saving}
              loadingLabel={t('button.loading')}
              onClick={() => void submit()}
            >
              {mode === 'create' ? t('payments.dialog.confirmCreate') : t('payments.dialog.confirmEdit')}
            </Button>
            <Button variant="outline" size="md" disabled={saving || addingMethod} onClick={onClose}>
              {t('dialog.cancel')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
