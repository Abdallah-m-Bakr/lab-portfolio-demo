import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Input,
  OutstandingCell,
  PageHeader,
  Select,
  Spinner,
  FieldGroup,
  useDialogEscape,
} from '../../components';
import { listCustomers, createCustomer, getCustomer, type CustomerRecord } from '../../api/customers';
import { createVisit, type LineItemInput } from '../../api/visits';
import { listPaymentMethods } from '../../api/paymentMethods';
import { ApiError } from '../../api/client';
import { describeApiError } from '../../api/errorMapping';
import { useDebouncedValue } from '../../lib/hooks';
import { newClientRequestId } from '../../lib/requestIds';
import { toNativeDateTimeValue } from '../../lib/date';
import {
  MONEY_PATTERN,
  moneyToScaledInt,
  validateAgeComponent,
  validateEgyptianPhone,
  validateMoneyAmount,
  validatePersonName,
} from '../../lib/validation';
import { LineItemsEditor, type EditorRow } from './line-items-editor';
import { formatCustomerWarnings } from '../customers/duplicate-warning';
import './visits.css';

/**
 * New-visit workflow (wave FR-UX-004/FR-UX-005/FR-UX-008 + DR-51/52/53,
 * reworked per the operator note): - customer choosing is ONE direct search
 * experience: a name field and a separate phone field, both probed against
 * the SERVER (`/customers?q=`, debounced, bounded page — the client never
 * loads the whole customers table); every match appears as a selectable row
 * showing name — phone (same phone kept apart); selection only happens on an
 * explicit click — never auto-picked; NO legacy dropdown exists; - when
 * nothing matches, «إضافة عميل جديد» appears INSIDE the search results (its
 * dialog is seeded from the typed values and creation happens ONLY on the
 * explicit confirm — an existing customer's record is never auto-modified,
 * and the file keeps name+mobile only, DR-51); - per-visit operating fields:
 * doctor name + patient age (never on the customer file); - optional item
 * prices (unpriced rows are deliberate, DR-53) and an optional APPROVED
 * manual total (overrides the derived sum, DR-52); - the FIRST-PAYMENT
 * section is ALWAYS visible: the operator types the amount directly (no
 * checkbox step); empty amount = no payment, a filled amount posts the
 * ride-along payment whose rules (≤ outstanding, resolved total) the server
 * couples into one transaction; - `clientRequestId` is generated ONCE per
 * attempt and kept across failed retries, so a double click or a replayed
 * submit can never create a second visit (FR-UX-008); the submit button
 * locks while a request is in flight.
 */

// Completion DR-67: the visit instant is SYSTEM-generated — no user control.

interface InlineDraft {
  name: string;
  phone: string;
}

/** UI-only sentinel for the «مختلط» entry inside the payment-method select —
 * never leaves the client (real method codes are ASCII initials or `PM-…`,
 * so an underscore sentinel can never collide). */
const MIXED_METHOD_VALUE = '__MIXED__';

/** One portion of the mixed draft (amount + its own method). */
interface MixedPortion {
  amount: string;
  methodCode: string;
}

/** The mixed ride-along ships TWO rows and an optional THIRD (product rule —
 * the server mirrors it as 2..3 distinct-method splits). */
const emptyMixedPortions = (): MixedPortion[] => [
  { amount: '', methodCode: '' },
  { amount: '', methodCode: '' },
];

/** Literal i18n keys per portion row (index-stable, lint-friendly). */
const MIXED_AMOUNT_LABEL_KEYS = [
  'visitsScreen.new.mixedAmountLabel1',
  'visitsScreen.new.mixedAmountLabel2',
  'visitsScreen.new.mixedAmountLabel3',
] as const;
const MIXED_METHOD_LABEL_KEYS = [
  'visitsScreen.new.mixedMethodLabel1',
  'visitsScreen.new.mixedMethodLabel2',
  'visitsScreen.new.mixedMethodLabel3',
] as const;

export function NewVisitPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  // ---- customer choosing (direct search, name + phone fields) ----
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(searchParams.get('customerId') ?? '');
  const [inlineConfirmOpen, setInlineConfirmOpen] = useState(false);
  const [inlineDraft, setInlineDraft] = useState<InlineDraft>({ name: '', phone: '' });
  const [inlineError, setInlineError] = useState<string | undefined>(undefined);
  const [inlineWarnings, setInlineWarnings] = useState<string[]>([]);
  const [inlineSaving, setInlineSaving] = useState(false);

  const debouncedName = useDebouncedValue(customerNameInput, 300);
  const debouncedPhone = useDebouncedValue(customerPhoneInput, 300);

  // Server search: `q` looks at BOTH the stored name and phone (contains);
  // typing the name part wins the wire probe, and when both parts are typed
  // the phone part narrows the ALREADY bounded server page locally (still
  // zero client-side loading of the full table — the page is server-filtered
  // and capped at 10 rows).
  const nameQuery = debouncedName.trim();
  const phoneQuery = debouncedPhone.trim();
  const searching = nameQuery !== '' || phoneQuery !== '';

  const customersQuery = useQuery({
    queryKey: ['visits-customers', nameQuery, phoneQuery],
    queryFn: () =>
      listCustomers({
        q: nameQuery !== '' ? nameQuery : phoneQuery,
        page: 1,
        pageSize: 10,
      }),
    enabled: searching,
  });

  const matches = useMemo(() => {
    const pageRows = customersQuery.data?.data ?? [];
    if (nameQuery !== '' && phoneQuery !== '') {
      return pageRows.filter((customer) => customer.phone.includes(phoneQuery));
    }
    return pageRows;
  }, [customersQuery.data, nameQuery, phoneQuery]);

  const selectedCustomer = matches.find((customer) => customer.id === selectedCustomerId);

  // The preselected customer (?customerId=…) may live on a non-first page:
  // load its exact record when the list does not contain it.
  const preselectedQuery = useQuery({
    queryKey: ['visits-preselected-customer', selectedCustomerId],
    queryFn: () => getCustomer(selectedCustomerId),
    enabled: selectedCustomerId !== '' && selectedCustomer === undefined,
  });

  const displayCustomer: CustomerRecord | undefined = selectedCustomer ?? preselectedQuery.data?.data;

  // ---- per-visit operating fields (DR-51; operator required-fields brief:
  // the doctor is MANDATORY and the age is THREE components — years/months/
  // days, individually optional on screen (an empty part is 0) but the trio
  // together must carry at least one positive value). ----
  const [doctorName, setDoctorName] = useState('');
  const [ageYears, setAgeYears] = useState('');
  const [ageMonths, setAgeMonths] = useState('');
  const [ageDays, setAgeDays] = useState('');
  // Gender brief: MANDATORY machine code, NO default selection on the form.
  const [gender, setGender] = useState<'' | 'male' | 'female'>('');
  const [genderError, setGenderError] = useState<string | undefined>(undefined);
  /* React contract: a radio carrying the `checked` prop needs its OWN
   * onChange — apply the chosen option here (the radiogroup keeps keypad
   * and a11y semantics; state lives in the two useState lines above). */
  const applyGender = (value: string) => {
    if (value === 'male' || value === 'female') {
      setGender(value);
      setGenderError(undefined);
    }
  };

  // ---- manual total + first payment (DR-52 / FR-UX-005) ----
  // The first-payment section is ALWAYS visible (no checkbox gate): an empty
  // amount simply sends no payment; a filled amount posts the ride-along
  // first payment whose bounds the server enforces in the same transaction.
  const [manualTotal, setManualTotal] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('');
  // ---- mixed first payment («مختلط»): TWO portions plus an optional THIRD,
  // all on DIFFERENT methods. The draft lives ONLY while the method select
  // sits on the sentinel — leaving it CLEARS everything, so hidden fields
  // never validate, never ride the payload, and never leave stale data. ----
  const [mixedPortions, setMixedPortions] = useState<MixedPortion[]>(emptyMixedPortions);
  const [mixedErrors, setMixedErrors] = useState<Record<number, { amount?: string; method?: string }>>({});
  const [mixedSumError, setMixedSumError] = useState<string | undefined>(undefined);
  const [mixedAmountLive, setMixedAmountLive] = useState<Record<number, string | undefined>>({});
  // DR-67 principle, applied to the payment instant too: the paid-at is
  // SYSTEM-stamped at save (server `now()` when the payload omits it) — the
  // control is a read-only display snapshot, same as the visit instant.
  const [paidAtDisplay] = useState(() => toNativeDateTimeValue(new Date()));

  // ---- items ----
  const [items, setItems] = useState<EditorRow[]>([{ name: '', price: '' }]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [itemByIndexError, setItemByIndexError] = useState<Record<number, { name?: string; price?: string }>>(
    {},
  );
  const [customerIdError, setCustomerIdError] = useState<string | undefined>(undefined);
  const [doctorError, setDoctorError] = useState<string | undefined>(undefined);
  const [ageError, setAgeError] = useState<string | undefined>(undefined);
  const [manualTotalError, setManualTotalError] = useState<string | undefined>(undefined);
  const [paymentError, setPaymentError] = useState<string | undefined>(undefined);
  // ---- live validation (QA6 DR-71): immediate rules while typing, the full
  // rule on blur/submit, cleared the moment the value becomes valid ----
  const [ageComponentLive, setAgeComponentLive] = useState<
    Record<'years' | 'months' | 'days', string | undefined>
  >({
    years: undefined,
    months: undefined,
    days: undefined,
  });
  const [manualTotalLive, setManualTotalLive] = useState<string | undefined>(undefined);
  const [payAmountLive, setPayAmountLive] = useState<string | undefined>(undefined);
  const [payMethodLive, setPayMethodLive] = useState<string | undefined>(undefined);
  const [inlineNameLive, setInlineNameLive] = useState<string | undefined>(undefined);
  const [inlinePhoneLive, setInlinePhoneLive] = useState<string | undefined>(undefined);
  const [rowClientErrors, setRowClientErrors] = useState<Record<number, { name?: string; price?: string }>>(
    {},
  );

  // One idempotency key per attempt: kept across failed submits so a RETRY of
  // the same intent replays (or is deduplicated server-side) instead of
  // creating a SECOND visit from a double click.
  const [clientRequestId, setClientRequestId] = useState(() => newClientRequestId());
  /** DR-67: the visit instant is SYSTEM-OWNED — displayed read-only (filled
   * with the local now at form-open; the server stamps its own at create). */
  const [visitAtDisplay] = useState(() => toNativeDateTimeValue(new Date()));

  useEffect(() => {
    if (selectedCustomerId !== '') {
      setCustomerIdError(undefined);
    }
  }, [selectedCustomerId]);

  // Dialog Esc path: cancel semantically (confirm dialog does not save).
  useDialogEscape({
    open: inlineConfirmOpen,
    onCancel: () => {
      if (!inlineSaving) {
        setInlineConfirmOpen(false);
      }
    },
    guarded: inlineSaving,
  });

  const methodsQuery = useQuery({
    queryKey: ['payment-methods'],
    queryFn: listPaymentMethods,
  });

  /** Real operator methods only (never the «مختلط» sentinel — a sub-method is
   * always a REAL method by construction). */
  const realMethodOptions = useMemo(
    () => (methodsQuery.data?.data ?? []).map((method) => ({ value: method.code, label: method.name })),
    [methodsQuery.data],
  );

  /** Clears the whole mixed draft — run whenever the method select leaves the
   * sentinel, so the hidden fields neither validate nor ride the payload. */
  const resetMixedDraft = (): void => {
    setMixedPortions(emptyMixedPortions());
    setMixedErrors({});
    setMixedSumError(undefined);
    setMixedAmountLive({});
  };

  const mixedActive = payMethod === MIXED_METHOD_VALUE;

  /** Live allocation remainder while every portion amount parses (scaled
   * BigInt — the same exact counter the payment dialog shows). */
  const mixedRemaining = useMemo<bigint | null>(() => {
    if (!mixedActive) {
      return null;
    }
    const total = payAmount.trim();
    if (!MONEY_PATTERN.test(total)) {
      return null;
    }
    let sum = 0n;
    for (const portion of mixedPortions) {
      const value = portion.amount.trim();
      if (!MONEY_PATTERN.test(value)) {
        return null; // an unparsable portion hides the live counter
      }
      sum += moneyToScaledInt(value);
    }
    return moneyToScaledInt(total) - sum;
  }, [mixedActive, payAmount, mixedPortions]);

  /** «الباقي» (operator display brief): approved total − paid, EXACT cents
   * (scaled BigInt — the system's money math; formatted like every other
   * money figure). Sources mirror the server's own rule (DR-52/DR-53): the
   * total is the manual total when entered, else Σ PRICED items only
   * (unpriced rows never contribute); paid is the first-payment amount.
   * While any participating input is mid-typing/invalid, or no priced item
   * and no manual total exist, the value is withheld ('null') — never a
   * wrong number. Display-only: it changes no payment rule (the server
   * re-validates everything at submit). */
  const remaining = useMemo<{ value: string } | null>(() => {
    const manual = manualTotal.trim();
    let totalScaled: bigint | null = null;
    if (manual !== '') {
      if (!MONEY_PATTERN.test(manual)) {
        return null; // mid-typing manual total — withhold
      }
      totalScaled = moneyToScaledInt(manual);
    } else {
      let itemsSum: bigint | null = null;
      for (const row of items) {
        const price = row.price.trim();
        if (price === '') {
          continue; // unpriced rows never contribute (DR-53)
        }
        if (!MONEY_PATTERN.test(price)) {
          return null; // a mid-typing price — withhold
        }
        itemsSum = (itemsSum ?? 0n) + moneyToScaledInt(price);
      }
      if (itemsSum === null) {
        return null; // nothing derivable yet
      }
      totalScaled = itemsSum;
    }
    const paidRaw = payAmount.trim();
    let paidScaled = 0n;
    if (paidRaw !== '') {
      if (!MONEY_PATTERN.test(paidRaw)) {
        return null; // mid-typing payment — withhold
      }
      paidScaled = moneyToScaledInt(paidRaw);
    }
    const diff = totalScaled - paidScaled; // negative = would-be overpayment (server rejects at submit)
    const whole = diff / 100n;
    const fraction = (diff % 100n).toString().replace('-', '').padStart(2, '0');
    const sign = diff < 0n ? '-' : '';
    return { value: `${sign}${whole < 0n ? -whole : whole}.${fraction}` };
  }, [manualTotal, items, payAmount]);

  const createInlineCustomer = async (): Promise<void> => {
    setInlineSaving(true);
    setInlineError(undefined);
    setInlineWarnings([]);
    try {
      const envelope = await createCustomer({ name: inlineDraft.name, phone: inlineDraft.phone });
      // FR-CUST-005 (DR-03): duplicates ride a successful 2xx — surface them
      // beside the selected customer; the flow (select + invalidate) continues.
      setInlineWarnings(
        formatCustomerWarnings(
          envelope.warnings ?? [],
          t('customersScreen.warnings.duplicatePhone'),
          t('customersScreen.warnings.other'),
          i18n.language === 'en' ? ', ' : '، ',
        ),
      );
      void queryClient.invalidateQueries({ queryKey: ['visits-customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      setInlineDraft({ name: '', phone: '' });
      setInlineConfirmOpen(false);
      setSelectedCustomerId(envelope.data.id);
      // The freshly created customer is now the chosen one: stop probing the
      // two search fields for the stale typed fragments.
      setCustomerNameInput('');
      setCustomerPhoneInput('');
    } catch (error) {
      setInlineError(describeApiError(error).message);
    } finally {
      setInlineSaving(false);
    }
  };

  /** Explicit-row click ONLY: a match is never pre-picked by the search. */
  const selectCustomer = (customer: CustomerRecord): void => {
    setSelectedCustomerId(customer.id);
    setInlineWarnings([]); // stale advisories belong to the previous customer
  };

  /** Deselect to search again; the typed fragments return as helpful seeds. */
  const deselectCustomer = (): void => {
    setSelectedCustomerId('');
    setInlineWarnings([]);
    setCustomerNameInput(displayCustomer?.name ?? customerNameInput);
    setCustomerPhoneInput(displayCustomer?.phone ?? customerPhoneInput);
  };

  /** The add-new entry INSIDE the search experience: the dialog opens seeded
   * with the typed values, and creation still happens ONLY on the explicit
   * confirm (no customer record changes silently). */
  const openInlineCustomerDialog = (): void => {
    setInlineDraft({ name: customerNameInput.trim(), phone: customerPhoneInput.trim() });
    setInlineError(undefined);
    setInlineConfirmOpen(true);
  };

  // ---- live rule runners (typing = immediate-only; blur/submit = strict) ----
  /** Age COMPONENT runner: digits-only + component bound (years 150,
   * months 11, days 30 — a full period rolls into the next unit). */
  const runAgeComponentRule = (
    part: 'years' | 'months' | 'days',
    value: string,
    strict: boolean,
  ): string | undefined => {
    const max = part === 'years' ? 150 : part === 'months' ? 11 : 30;
    const key = validateAgeComponent(value, { max, strict });
    const message = key === undefined ? undefined : t(key);
    setAgeComponentLive((previous) => ({ ...previous, [part]: message }));
    return message;
  };
  const runManualTotalRule = (value: string, strict: boolean): void => {
    const key = validateMoneyAmount(value, { strict });
    setManualTotalLive(key === undefined ? undefined : t(key));
  };
  const runPayAmountRule = (value: string, strict: boolean): void => {
    // `scaled` makes the strict pass ALSO enforce positivity (a lone
    // positiveOnly flag without a scaler never checks > 0).
    const key = validateMoneyAmount(value, { strict, positiveOnly: true, scaled: moneyToScaledInt });
    setPayAmountLive(key === undefined ? undefined : t(key));
  };
  /** Mixed portion amounts share the payment-amount rule (strict positive). */
  const runMixedAmountRule = (value: string, strict: boolean): string | undefined => {
    const key = validateMoneyAmount(value, { strict, positiveOnly: true, scaled: moneyToScaledInt });
    return key === undefined ? undefined : t(key);
  };
  /** Line-item rows: the name is required; the optional price is strict money.
   * Immediate char rules fire while typing; full rules on submit. */
  const runRowsRule = (
    rows: EditorRow[],
    strict: boolean,
  ): Record<number, { name?: string; price?: string }> => {
    const next: Record<number, { name?: string; price?: string }> = {};
    rows.forEach((row, index) => {
      const entry: { name?: string; price?: string } = {};
      if (row.name.trim() === '' && row.price.trim() !== '') {
        entry.name = t('api.NAME_REQUIRED');
      } else if (
        strict &&
        row.name.trim() === '' &&
        row.price.trim() === '' &&
        index === 0 &&
        rows.length === 1
      ) {
        entry.name = t('api.LINE_ITEMS_EMPTY');
      }
      if (row.price.trim() !== '') {
        const key = validateMoneyAmount(row.price, { strict });
        if (key !== undefined) {
          entry.price = t(key);
        }
      }
      if (entry.name !== undefined || entry.price !== undefined) {
        next[index] = entry;
      }
    });
    return next;
  };

  const submitVisit = async (): Promise<void> => {
    if (submitting) {
      return;
    }
    // ---- strict client gates BEFORE any request (the server re-enforces all
    // of it — these exist to surface errors in place, per field) ----
    if (selectedCustomerId === '') {
      setCustomerIdError(t('api.REQUIRED'));
      return;
    }
    // Operator required-fields brief: doctor MANDATORY + three-part age.
    if (doctorName.trim() === '') {
      setDoctorError(t('api.DOCTOR_NAME_REQUIRED'));
      return;
    }
    if (gender === '') {
      setGenderError(t('visitsScreen.new.genderRequired'));
      return;
    }
    setGenderError(undefined);
    const ageParts = [
      { part: 'years' as const, value: ageYears },
      { part: 'months' as const, value: ageMonths },
      { part: 'days' as const, value: ageDays },
    ];
    let ageInvalid = false;
    for (const entry of ageParts) {
      const message = runAgeComponentRule(entry.part, entry.value, true);
      if (message !== undefined) {
        ageInvalid = true;
      }
    }
    const ageAllZero = ageYears.trim() === '' && ageMonths.trim() === '' && ageDays.trim() === '';
    const ageAllExplicitZero =
      ['0', '00', '000'].includes(ageYears.trim()) &&
      ['0', '00'].includes(ageMonths.trim()) &&
      ['0', '00'].includes(ageDays.trim());
    if (!ageInvalid && (ageAllZero || ageAllExplicitZero)) {
      setAgeError(t('visitsScreen.new.ageAllZero'));
      ageInvalid = true;
    }
    if (ageInvalid) {
      return;
    }
    setAgeError(undefined);
    const manualKey = validateMoneyAmount(manualTotal, { strict: true });
    if (manualKey !== undefined) {
      setManualTotalError(t(manualKey));
      setManualTotalLive(t(manualKey));
      return;
    }
    const rowProblems = runRowsRule(items, true);
    if (Object.keys(rowProblems).length > 0) {
      setRowClientErrors(rowProblems);
      setFormError(t('visitsScreen.new.itemsFixHint'));
      return;
    }
    const amountFilled = payAmount.trim() !== '';
    const payKey = validateMoneyAmount(payAmount, {
      strict: true,
      positiveOnly: true,
      scaled: moneyToScaledInt,
    });
    if (amountFilled && payKey !== undefined) {
      setPaymentError(t(payKey));
      setPayAmountLive(t(payKey));
      return;
    }
    if (!amountFilled && payMethod !== '') {
      setPaymentError(t('payments.dialog.amountRequiredWithMethod'));
      return;
    }
    if (amountFilled && payMethod === '') {
      setPaymentError(t('payments.dialog.methodRequired'));
      setPayMethodLive(t('payments.dialog.methodRequired'));
      return;
    }
    // ---- «مختلط» strict gates (the server re-enforces every rule) ----
    if (amountFilled && payMethod === MIXED_METHOD_VALUE) {
      const nextMixedErrors: Record<number, { amount?: string; method?: string }> = {};
      // NOTE: forEach (never 'every') — every() short-circuits on the first
      // false and would skip the remaining rows' amount errors.
      let amountsShapeOk = true;
      mixedPortions.forEach((portion, index) => {
        if (portion.amount.trim() === '') {
          nextMixedErrors[index] = { ...nextMixedErrors[index], amount: t('api.REQUIRED') };
          amountsShapeOk = false;
          return;
        }
        const key = runMixedAmountRule(portion.amount, true);
        if (key !== undefined) {
          nextMixedErrors[index] = { ...nextMixedErrors[index], amount: key };
          amountsShapeOk = false;
        }
      });
      mixedPortions.forEach((portion, index) => {
        if (portion.methodCode === '') {
          nextMixedErrors[index] = {
            ...nextMixedErrors[index],
            method: t('payments.dialog.methodRequired'),
          };
        }
      });
      // All portions ride DIFFERENT methods — every row sharing a code with
      // another row is flagged (least surprise: the operator sees each clash).
      mixedPortions.forEach((portion, index) => {
        if (portion.methodCode === '') {
          return;
        }
        const repeatsElsewhere = mixedPortions.some(
          (other, otherIndex) => otherIndex !== index && other.methodCode === portion.methodCode,
        );
        if (repeatsElsewhere) {
          nextMixedErrors[index] = {
            ...nextMixedErrors[index],
            method: t('visitsScreen.new.mixedMethodsDiffer'),
          };
        }
      });
      const mixedSum = amountsShapeOk
        ? mixedPortions.reduce((sum, portion) => sum + moneyToScaledInt(portion.amount.trim()), 0n)
        : null;
      const sumOk = mixedSum !== null && mixedSum === moneyToScaledInt(payAmount.trim());
      if (!sumOk) {
        setMixedSumError(
          t('visitsScreen.new.mixedSumMismatch', {
            expected: payAmount.trim(),
            actual:
              mixedSum === null ? '—' : `${mixedSum / 100n}.${(mixedSum % 100n).toString().padStart(2, '0')}`,
          }),
        );
      } else {
        setMixedSumError(undefined);
      }
      if (Object.keys(nextMixedErrors).length > 0 || !sumOk) {
        setMixedErrors(nextMixedErrors);
        if (Object.keys(nextMixedErrors).length > 0) {
          setFormError(t('visitsScreen.new.mixedFixHint'));
        }
        return;
      }
      setMixedErrors({});
      setMixedSumError(undefined);
    }
    setSubmitting(true);
    setFormError(undefined);
    setItemByIndexError({});
    setRowClientErrors({});
    setPayMethodLive(undefined);
    setCustomerIdError(undefined);
    setDoctorError(undefined);
    setAgeError(undefined);
    setManualTotalError(undefined);
    setPaymentError(undefined);
    const lineItems: LineItemInput[] = items
      .filter((row) => row.name !== '' || row.price !== '')
      .map((row) => (row.price === '' ? { name: row.name } : { name: row.name, price: row.price }));

    // The paid instant is SYSTEM-stamped (DR-67 pattern): the payload carries
    // no `paidAt` — the server records its own now() inside the transaction.
    const firstPayment =
      payAmount.trim() !== '' && payMethod !== ''
        ? payMethod === MIXED_METHOD_VALUE
          ? {
              amount: payAmount.trim(),
              splits: mixedPortions.map((portion) => ({
                amount: portion.amount.trim(),
                methodCode: portion.methodCode,
              })),
            }
          : { amount: payAmount.trim(), methodCode: payMethod }
        : undefined;

    try {
      const envelope = await createVisit({
        customerId: selectedCustomerId,
        lineItems,
        doctorName: doctorName.trim(),
        gender,
        // Age-components contract: ints with empty parts normalized to 0.
        patientAge: {
          years: Number(ageYears.trim() === '' ? '0' : ageYears.trim()),
          months: Number(ageMonths.trim() === '' ? '0' : ageMonths.trim()),
          days: Number(ageDays.trim() === '' ? '0' : ageDays.trim()),
        },
        ...(manualTotal.trim() === '' ? {} : { manualTotal: manualTotal.trim() }),
        ...(firstPayment !== undefined ? { payment: firstPayment } : {}),
        clientRequestId,
      });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['visits-list'] });
      // Attempt succeeded: the next visit gets a fresh key.
      setClientRequestId(newClientRequestId());
      navigate(`/visits/${envelope.data.id}`);
    } catch (error) {
      const localized = describeApiError(error);
      if (error instanceof ApiError) {
        // The idempotency-key DTO violation invalidates THIS key only.
        if ((error.fieldErrors ?? []).some((item) => item.field === 'clientRequestId')) {
          setClientRequestId(newClientRequestId());
        }
        const rows: Record<number, { name?: string; price?: string }> = {};
        for (const item of error.fieldErrors ?? []) {
          const nested = /^lineItems\.(\d+)\.(name|price)$/.exec(item.field);
          if (nested !== null) {
            const index = Number(nested[1]);
            const field = (nested[2] === 'name' ? 'name' : 'price') as 'name' | 'price';
            const message =
              localized.fieldErrors.find((view) => view.field === item.field)?.message ?? localized.message;
            rows[index] = { ...rows[index], [field]: message };
          } else if (item.field === 'customerId') {
            if (customerIdError === undefined) {
              setCustomerIdError(localized.message);
            }
          } else if (item.field === 'doctorName') {
            if (doctorError === undefined) {
              setDoctorError(localized.message);
            }
          } else if (item.field === 'gender') {
            if (genderError === undefined) {
              setGenderError(localized.message);
            }
          } else if (item.field === 'patientAge' || item.field.startsWith('patientAge.')) {
            if (ageError === undefined) {
              setAgeError(localized.message);
            }
          } else if (item.field === 'manualTotal') {
            if (manualTotalError === undefined) {
              setManualTotalError(localized.message);
            }
          } else if (item.field.startsWith('payment')) {
            if (paymentError === undefined) {
              setPaymentError(localized.message);
            }
          }
        }
        setItemByIndexError(rows);
      }
      setFormError(localized.message);
    } finally {
      setSubmitting(false);
    }
  };

  const rowErrorFor = (index: number, field: 'name' | 'price'): string | undefined =>
    itemByIndexError[index]?.[field] ?? rowClientErrors[index]?.[field];

  const inlineConfirmReady = inlineDraft.name.trim() !== '' && inlineDraft.phone.trim() !== '';

  return (
    <>
      <PageHeader
        title={t('page.newVisit.title')}
        subtitle={t('page.newVisit.subtitle')}
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate('/visits')}>
            {t('visitsScreen.detail.back')}
          </Button>
        }
      />

      <form
        className="lms-visit-new"
        onSubmit={(event) => {
          event.preventDefault();
          void submitVisit();
        }}
      >
        <section className="lms-card" aria-label={t('visitsScreen.new.customerSection')}>
          {/* QA6 reorganization: ONE collapsible section per concern, ALL open
           * by default (DR-73). Folding NEVER loses typed values — the state
           * lives above this tree. */}
          <FieldGroup title={t('visitsScreen.new.sectionCustomer')}>
            <div className="lms-visits-toolbar lms-visit-customer">
              {/* Operator guidance (search brief): ONE plain sentence ABOVE the
               * two optional fields — typing EITHER fragment searches existing
               * customers server-side; nothing is ever auto-created. */}
              <p className="lms-report-meta" style={{ margin: 0 }}>
                {t('visitsScreen.new.searchGuide')}
              </p>
              {/* ROW 1 (operator layout brief): name 50% + phone 50% */}
              <div className="lms-visit-customer__fields">
                <Input
                  value={customerNameInput}
                  label={t('visitsScreen.new.customerNameField')}
                  helper={t('visitsScreen.new.searchHint')}
                  optionalMark={t('visitsScreen.new.searchFieldsMark')}
                  onChange={(event) => setCustomerNameInput(event.target.value)}
                  placeholder={t('visitsScreen.new.customerSearchPlaceholder')}
                  disabled={submitting}
                />
                <Input
                  value={customerPhoneInput}
                  label={t('visitsScreen.new.customerPhoneField')}
                  placeholder={t('visitsScreen.new.customerPhonePlaceholder')}
                  optionalMark={t('visitsScreen.new.searchFieldsMark')}
                  inputMode="tel"
                  onChange={(event) => setCustomerPhoneInput(event.target.value)}
                  disabled={submitting}
                />
              </div>

              {/* ROW 2: chosen patient 50% + system datetime 50% (read-only) */}
              <div className="lms-visit-customer__row2">
                <div className="lms-visit-customer__selected-slot">
                  {/* The chosen customer IS the required input (customerId is
                   * server-required) — hand-rolled asterisk, same token style
                   * the Input/Select components render. */}
                  <p className="lms-input__label">
                    {t('visitsScreen.new.selectedCustomerField')}{' '}
                    <span className="lms-input__required" aria-hidden="true">
                      *
                    </span>
                  </p>
                  {selectedCustomerId !== '' ? (
                    <div className="lms-visit-customer__selected">
                      <p style={{ margin: 0 }}>
                        <strong>
                          {displayCustomer?.name !== undefined
                            ? `${displayCustomer.name} (${displayCustomer.phone})`
                            : t('visitsScreen.new.loadingCustomer')}
                        </strong>
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={submitting}
                        onClick={deselectCustomer}
                      >
                        {t('visitsScreen.new.changeCustomer')}
                      </Button>
                    </div>
                  ) : (
                    <div className="lms-visit-customer__selected lms-visit-customer__selected--empty">
                      <p style={{ margin: 0 }}>{t('visitsScreen.new.noCustomerSelected')}</p>
                    </div>
                  )}
                </div>
                <Input
                  label={t('visitsScreen.new.visitAtReadOnly')}
                  helper={t('visitsScreen.new.visitAtReadOnlyHelper')}
                  type="datetime-local"
                  value={visitAtDisplay}
                  readOnly={true}
                  data-testid="visit-at-readonly"
                />
              </div>

              {/* search feedback BELOW the two rows (full width) */}
              {customersQuery.isFetching ? <Spinner label={t('button.loading')} size="sm" /> : null}
              {customerIdError !== undefined ? (
                <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                  {customerIdError}
                </p>
              ) : null}
              {selectedCustomerId === '' &&
              searching &&
              customersQuery.isFetching &&
              !customersQuery.isSuccess ? (
                <p className="lms-report-meta" style={{ margin: 0 }}>
                  {t('visitsScreen.new.searching')}
                </p>
              ) : selectedCustomerId === '' && searching && matches.length === 0 ? (
                // No match anywhere: «إضافة عميل جديد» lives INSIDE the search
                // experience (never a standalone pre-existing button) — the
                // dialog opens seeded with what was typed.
                <div className="lms-visit-customer__empty">
                  <p className="lms-report-meta" style={{ margin: 0 }}>
                    {t('visitsScreen.new.noCustomerFound')}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={submitting}
                    onClick={openInlineCustomerDialog}
                  >
                    {t('visitsScreen.new.createInline')}
                  </Button>
                </div>
              ) : selectedCustomerId === '' && searching ? (
                <ul className="lms-visit-customer__results" aria-label={t('visitsScreen.new.results')}>
                  {matches.map((match) => (
                    <li key={match.id}>
                      <button
                        type="button"
                        className="lms-visit-customer__result"
                        aria-label={t('visitsScreen.new.resultAria', {
                          name: match.name,
                          phone: match.phone,
                        })}
                        onClick={() => selectCustomer(match)}
                        disabled={submitting}
                      >
                        <span className="lms-visit-customer__result-name">{match.name}</span>
                        <span className="lms-visit-customer__result-phone">{match.phone}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              {inlineWarnings.length > 0 ? (
                <div
                  role="status"
                  style={{
                    margin: 0,
                    paddingInlineStart: '8px',
                    borderInlineStart: '3px solid var(--color-secondary)',
                  }}
                >
                  {inlineWarnings.map((line, index) => (
                    <p key={index} style={{ margin: 0 }}>
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          </FieldGroup>
        </section>

        {/* ============ SECTION 2: visit fields (doctor + age, DR-51) ============ */}
        <section className="lms-card" aria-label={t('visitsScreen.new.sectionVisit')}>
          <FieldGroup title={t('visitsScreen.new.sectionVisit')}>
            {/* Operator layout brief (final): ROW 1 = doctor 50% | gender
             * 50%; ROW 2 = ONE «العمر» heading row above the three age
             * fields, each taking an equal third of the FULL row width
             * (per-field labels kept). */}
            <div className="lms-visit-operational--agerow">
              <div className="lms-visit-operational--agerow__top">
                <Input
                  label={t('visitsScreen.new.doctorName')}
                  helper={t('visitsScreen.new.doctorNameHelper')}
                  value={doctorName}
                  maxLength={255}
                  error={doctorError}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setDoctorName(event.target.value);
                    if (event.target.value.trim() !== '') {
                      setDoctorError(undefined);
                    }
                  }}
                />
                {/* Operator brief: the gender is a TWO-option RADIO group
                 * (ذكر / أنثى) — native radios keep keyboard/arrows and screen
                 * readers for free; NO default is pre-selected. */}
                <div className="lms-field lms-visit-gender" data-testid="gender-radios">
                  <p className="lms-input__label" id="visit-gender-label">
                    {t('visitsScreen.new.genderLabel')}{' '}
                    <span className="lms-input__required" aria-hidden="true">
                      *
                    </span>
                  </p>
                  <div
                    className="lms-visit-gender__options"
                    role="radiogroup"
                    aria-labelledby="visit-gender-label"
                    aria-required="true"
                    data-testid="gender-radiogroup"
                  >
                    <label className="lms-visit-gender__option">
                      <input
                        type="radio"
                        name="visit-gender"
                        value="male"
                        checked={gender === 'male'}
                        onChange={(event) => applyGender(event.currentTarget.value)}
                        data-testid="gender-male"
                      />
                      <span>{t('gender.male')}</span>
                    </label>
                    <label className="lms-visit-gender__option">
                      <input
                        type="radio"
                        name="visit-gender"
                        value="female"
                        checked={gender === 'female'}
                        onChange={(event) => applyGender(event.currentTarget.value)}
                        data-testid="gender-female"
                      />
                      <span>{t('gender.female')}</span>
                    </label>
                  </div>
                  <p
                    className={
                      genderError !== undefined ? 'lms-field__line lms-field__line--error' : 'lms-field__line'
                    }
                    aria-live="polite"
                  >
                    {genderError ?? t('visitsScreen.new.genderPlaceholder')}
                  </p>
                </div>
              </div>
              <div className="lms-visit-operational--agerow__bottom">
                {/* Operator brief: ONE «العمر» heading sits ABOVE the three
                 * individually-labeled fields (labels stay as-is). */}
                <p className="lms-input__label lms-visit-agegroup__heading">
                  {t('visitsScreen.new.ageGroupLabel')}{' '}
                  <span className="lms-input__required" aria-hidden="true">
                    *
                  </span>
                </p>
                <Input
                  label={t('visitsScreen.new.patientAgeYears')}
                  value={ageYears}
                  inputMode="numeric"
                  maxLength={3}
                  data-testid="age-years"
                  error={ageComponentLive.years}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setAgeYears(event.target.value);
                    runAgeComponentRule('years', event.target.value, false);
                    setAgeError(undefined);
                  }}
                  onBlur={(event) => runAgeComponentRule('years', event.target.value, true)}
                />
                <Input
                  label={t('visitsScreen.new.patientAgeMonths')}
                  value={ageMonths}
                  inputMode="numeric"
                  maxLength={2}
                  data-testid="age-months"
                  error={ageComponentLive.months}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setAgeMonths(event.target.value);
                    runAgeComponentRule('months', event.target.value, false);
                    setAgeError(undefined);
                  }}
                  onBlur={(event) => runAgeComponentRule('months', event.target.value, true)}
                />
                <Input
                  label={t('visitsScreen.new.patientAgeDays')}
                  helper={ageError ?? t('visitsScreen.new.patientAgeHelperNew')}
                  value={ageDays}
                  inputMode="numeric"
                  maxLength={2}
                  data-testid="age-days"
                  error={ageComponentLive.days}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setAgeDays(event.target.value);
                    runAgeComponentRule('days', event.target.value, false);
                    setAgeError(undefined);
                  }}
                  onBlur={(event) => runAgeComponentRule('days', event.target.value, true)}
                />
              </div>
            </div>
          </FieldGroup>
        </section>

        {/* ============ SECTION 3: analysis line items ============ */}
        <section className="lms-card" aria-label={t('visitsScreen.new.sectionItems')}>
          <FieldGroup title={t('visitsScreen.new.sectionItems')}>
            <p className="lms-page-header__subtitle" style={{ margin: 0 }}>
              {t('visitsScreen.new.itemsHint')}
            </p>
            <LineItemsEditor
              rows={items}
              onChange={(next) => {
                setItems(next);
                setRowClientErrors(runRowsRule(next, false));
              }}
              nameLabel={t('visitsScreen.new.itemName')}
              priceLabel={t('visitsScreen.new.itemPrice')}
              addItemLabel={t('visitsScreen.new.addItem')}
              removeItemLabel={t('visitsScreen.new.removeItem')}
              requiredMark={t('input.requiredMark')}
              priceHelper={t('visitsScreen.new.priceOptionalHint')}
              rowErrorFor={rowErrorFor}
              disabled={submitting}
            />
          </FieldGroup>
        </section>

        {/* ============ SECTION 4: money (payment FIRST, manual total LAST) ============ */}
        <section className="lms-card" aria-label={t('visitsScreen.new.sectionMoney')}>
          <FieldGroup title={t('visitsScreen.new.sectionMoney')}>
            {/* Operator layout brief: amount / method / system paidAt share ONE
             * responsive row (lms-form-grid — collapses column-by-column on
             * narrow screens; no horizontal overflow). The inner structure of
             * the first-payment section (fieldset + legend + hint) is kept. */}
            <fieldset className="lms-visit-paynow">
              <legend className="lms-input__label">{t('visitsScreen.new.payNowSection')}</legend>
              <p className="lms-report-meta" style={{ marginTop: 0 }}>
                {t('visitsScreen.new.payNowHint')}
              </p>
              <div className="lms-form-grid">
                <Input
                  label={t('payments.dialog.amountLabel')}
                  helper={t('payments.dialog.outstandingHintAmountUnknown')}
                  value={payAmount}
                  inputMode="decimal"
                  data-testid="pay-amount"
                  error={paymentError ?? payAmountLive}
                  required={payMethod !== ''}
                  srLabel={t('input.requiredMark')}
                  optionalMark={payMethod === '' ? t('input.optionalMark') : undefined}
                  onChange={(event) => {
                    setPayAmount(event.target.value);
                    runPayAmountRule(event.target.value, false);
                  }}
                  onBlur={(event) => runPayAmountRule(event.target.value, true)}
                />
                <Select
                  label={t('payments.dialog.methodLabel')}
                  data-testid="pay-method"
                  options={[
                    { value: '', label: t('payments.dialog.methodPlaceholder') },
                    ...realMethodOptions,
                    // «مختلط» needs TWO real methods to exist at all.
                    ...(realMethodOptions.length >= 2
                      ? [{ value: MIXED_METHOD_VALUE, label: t('payments.dialog.modeMixed') }]
                      : []),
                  ]}
                  helper={
                    methodsQuery.isFetching
                      ? t('button.loading')
                      : methodsQuery.isError
                        ? t('payments.dialog.methodsLoadFailed')
                        : realMethodOptions.length === 0
                          ? t('payments.dialog.methodsEmptyNewVisit')
                          : payMethodLive
                  }
                  error={payMethodLive}
                  value={payMethod}
                  required={payAmount.trim() !== ''}
                  srLabel={t('input.requiredMark')}
                  optionalMark={payAmount.trim() === '' ? t('input.optionalMark') : undefined}
                  onChange={(event) => {
                    const next = event.target.value;
                    setPayMethod(next);
                    setPayMethodLive(undefined);
                    if (next !== MIXED_METHOD_VALUE) {
                      // Leaving «مختلط»: the split draft is cleared whole — no
                      // stale values, no hidden-field validation, no payload.
                      resetMixedDraft();
                    }
                  }}
                />
                <Input
                  label={t('payments.dialog.paidAtLabel')}
                  helper={t('visitsScreen.new.paidAtReadOnlyHelper')}
                  type="datetime-local"
                  value={paidAtDisplay}
                  readOnly={true}
                  data-testid="paid-at-readonly"
                />
              </div>

              {mixedActive ? (
                <fieldset className="lms-visit-mixed" data-testid="mixed-payment-details">
                  <legend className="lms-input__label">{t('visitsScreen.new.mixedDetailsTitle')}</legend>
                  <p className="lms-report-meta" style={{ marginTop: 0 }}>
                    {t('visitsScreen.new.mixedHint')}
                  </p>
                  {mixedPortions.map((portion, index) => (
                    <div className="lms-form-grid lms-visit-mixed__row" key={index}>
                      <Input
                        label={t(MIXED_AMOUNT_LABEL_KEYS[index] ?? MIXED_AMOUNT_LABEL_KEYS[0])}
                        inputMode="decimal"
                        data-testid={`mixed-amount-${index + 1}`}
                        value={portion.amount}
                        error={mixedErrors[index]?.amount ?? mixedAmountLive[index]}
                        required={true}
                        srLabel={t('input.requiredMark')}
                        onChange={(event) => {
                          const value = event.target.value;
                          setMixedPortions((previous) =>
                            previous.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, amount: value } : row,
                            ),
                          );
                          setMixedAmountLive((previous) => ({
                            ...previous,
                            [index]: runMixedAmountRule(value, false),
                          }));
                          setMixedSumError(undefined);
                        }}
                        onBlur={(event) =>
                          setMixedAmountLive((previous) => ({
                            ...previous,
                            [index]: runMixedAmountRule(event.target.value, true),
                          }))
                        }
                      />
                      <Select
                        label={t(MIXED_METHOD_LABEL_KEYS[index] ?? MIXED_METHOD_LABEL_KEYS[0])}
                        data-testid={`mixed-method-${index + 1}`}
                        options={[
                          { value: '', label: t('payments.dialog.methodPlaceholder') },
                          ...realMethodOptions,
                        ]}
                        value={portion.methodCode}
                        error={mixedErrors[index]?.method}
                        required={true}
                        srLabel={t('input.requiredMark')}
                        onChange={(event) => {
                          const value = event.target.value;
                          setMixedPortions((previous) =>
                            previous.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, methodCode: value } : row,
                            ),
                          );
                          setMixedErrors((previous) => ({
                            ...previous,
                            [index]: { ...previous[index], method: undefined },
                          }));
                        }}
                      />
                      {index === 2 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          aria-label={t('visitsScreen.new.mixedRemoveThird')}
                          title={t('visitsScreen.new.mixedRemoveThird')}
                          onClick={() => {
                            // Remove the THIRD row only: the remaining pair is
                            // re-validated on the next submit (rule: ≥2 rows),
                            // and the live counter recomputes reactively.
                            setMixedPortions((previous) => previous.slice(0, 2));
                            setMixedErrors((previous) => {
                              const next = { ...previous };
                              delete next[2];
                              return next;
                            });
                            setMixedAmountLive((previous) => {
                              const next = { ...previous };
                              delete next[2];
                              return next;
                            });
                            setMixedSumError(undefined);
                          }}
                        >
                          ✕
                        </Button>
                      ) : null}
                    </div>
                  ))}
                  {mixedPortions.length === 2 && realMethodOptions.length >= 3 ? (
                    <div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={submitting}
                        onClick={() => {
                          setMixedPortions((previous) => [...previous, { amount: '', methodCode: '' }]);
                          setMixedSumError(undefined);
                        }}
                      >
                        {t('visitsScreen.new.mixedAddThird')}
                      </Button>
                    </div>
                  ) : null}
                  {mixedRemaining !== null ? (
                    <p
                      role="status"
                      className={
                        mixedRemaining === 0n
                          ? 'lms-visit-mixed__sum lms-visit-mixed__sum--ok'
                          : 'lms-visit-mixed__sum'
                      }
                    >
                      {mixedRemaining === 0n
                        ? t('payments.dialog.splitBalanced')
                        : t('payments.dialog.splitRemaining', {
                            amount: `${mixedRemaining / 100n}.${(mixedRemaining % 100n)
                              .toString()
                              .padStart(2, '0')}`,
                          })}
                    </p>
                  ) : null}
                  {mixedSumError !== undefined ? (
                    <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                      {mixedSumError}
                    </p>
                  ) : null}
                </fieldset>
              ) : null}
            </fieldset>

            {/* The approved manual total is the LAST element of the whole
             * form — sharing its row 50/50 with the live «الباقي» display
             * (operator brief; read-only, exact cents, same outstanding chip
             * styling the tables use). */}
            <div className="lms-visit-operational lms-visit-operational--money lms-visit-money-row">
              <Input
                label={t('visitsScreen.new.manualTotal')}
                helper={t('visitsScreen.new.manualTotalHelper')}
                value={manualTotal}
                inputMode="decimal"
                error={manualTotalError ?? manualTotalLive}
                optionalMark={t('input.optionalMark')}
                onChange={(event) => {
                  setManualTotal(event.target.value);
                  runManualTotalRule(event.target.value, false);
                }}
                onBlur={(event) => runManualTotalRule(event.target.value, true)}
              />
              <div className="lms-field">
                <p className="lms-input__label">{t('visitsScreen.new.remainingTitle')}</p>
                <p className="lms-visit-money-row__value" data-testid="remaining-value">
                  {remaining !== null ? (
                    <OutstandingCell value={remaining.value} />
                  ) : (
                    <span className="lms-visit-money-row__muted">—</span>
                  )}
                </p>
                <p className="lms-field__line">
                  {remaining !== null
                    ? t('visitsScreen.new.remainingHelper')
                    : t('visitsScreen.new.remainingUnavailable')}
                </p>
              </div>
              {formError !== undefined ? (
                <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                  {formError}
                </p>
              ) : null}
            </div>
          </FieldGroup>
        </section>

        <div className="lms-visit-actions">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            loadingLabel={t('visitsScreen.new.creating')}
            disabled={submitting}
            title={t('visitsScreen.new.submitGuardHint')}
          >
            {t('visitsScreen.new.submit')}
          </Button>
        </div>
      </form>

      {/* Inline-customer CONFIRMATION dialog: creating a customer file happens
          ONLY on this explicit confirm (never from an ambiguous search). */}
      {inlineConfirmOpen ? (
        <div
          className="lms-dialog__overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !inlineSaving) {
              setInlineConfirmOpen(false);
            }
          }}
        >
          <div
            className="lms-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t('visitsScreen.new.inlineConfirmTitle')}
          >
            <h2 className="lms-dialog__title">{t('visitsScreen.new.inlineConfirmTitle')}</h2>
            <div className="lms-dialog__body">
              <p style={{ margin: 0 }}>{t('visitsScreen.new.inlineConfirmBody')}</p>
              <div className="lms-form-grid">
                <Input
                  label={t('customersScreen.form.name')}
                  value={inlineDraft.name}
                  error={inlineNameLive}
                  maxLength={255}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  onChange={(event) => {
                    setInlineDraft({ ...inlineDraft, name: event.target.value });
                    const key = validatePersonName(event.target.value, true);
                    setInlineNameLive(key === undefined ? undefined : t(key));
                  }}
                />
                <Input
                  label={t('customersScreen.form.phone')}
                  value={inlineDraft.phone}
                  error={inlinePhoneLive}
                  required={true}
                  srLabel={t('input.requiredMark')}
                  inputMode="tel"
                  onChange={(event) => {
                    setInlineDraft({ ...inlineDraft, phone: event.target.value });
                    const key = validateEgyptianPhone(event.target.value, false);
                    setInlinePhoneLive(key === undefined ? undefined : t(key));
                  }}
                  onBlur={(event) => {
                    const key = validateEgyptianPhone(event.target.value, true);
                    setInlinePhoneLive(key === undefined ? undefined : t(key));
                  }}
                />
              </div>
              <p className="lms-report-meta" style={{ margin: 0 }}>
                {t('visitsScreen.new.inlineConfirmInfo')}
              </p>
              {inlineError !== undefined ? (
                <p role="alert" style={{ color: 'var(--color-error)', margin: 0 }}>
                  {inlineError}
                </p>
              ) : null}
              <div className="lms-dialog__actions">
                <Button
                  variant="primary"
                  size="md"
                  loading={inlineSaving}
                  loadingLabel={t('customersScreen.form.saving')}
                  disabled={!inlineConfirmReady && !inlineSaving}
                  aria-label={t('visitsScreen.new.inlineConfirmSubmit')}
                  onClick={() => void createInlineCustomer()}
                >
                  {t('visitsScreen.new.inlineConfirmSubmit')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  disabled={inlineSaving}
                  onClick={() => setInlineConfirmOpen(false)}
                >
                  {t('dialog.cancel')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
