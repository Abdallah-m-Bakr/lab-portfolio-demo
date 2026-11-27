import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, AlertTriangle, CheckCircle2, Info, X, XCircle } from './icons';
import './toast.css';

/**
 * Toast notifications (DESIGN_SYSTEM §7, A-07): 4 variants (success/warning/
 * error/info) with variant icons, bottom-center stack, manual dismiss button,
 * auto-dismiss 4s. The container announces politely (`aria-live="polite"`) and
 * animates per §6 (slide-in from block-end 200ms, 120ms out, reduced-motion
 * instant). Message text always comes from the i18n resources — callers pass
 * an already-localized message resolved through `t(...)`.
 */

export type ToastVariant = 'success' | 'warning' | 'error' | 'info';

export interface ToastEntry {
  id: number;
  variant: ToastVariant;
  /** Localized message (resolved by the caller through t()). */
  message: string;
}

const VARIANT_CLASS: Record<ToastVariant, string> = {
  success: 'lms-toast--success',
  warning: 'lms-toast--warning',
  error: 'lms-toast--error',
  info: 'lms-toast--info',
};

const VARIANT_ICON: Record<ToastVariant, typeof CheckCircle2> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
  info: Info,
};

/** §6: toasts auto-dismiss after 4s with manual close; out animation 120ms. */
const AUTO_DISMISS_MS = 4000;
const EXIT_MS = 120;

interface ToastContextValue {
  /** Pushes a localized toast; returns its id. */
  show: (variant: ToastVariant, message: string) => number;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextIdRef = useRef(1);

  const dismiss = useCallback((id: number): void => {
    // Exit finalization runs inside the item once it is flagged exiting.
    setToasts((current) => current.map((toast) => (toast.id === id ? { ...toast, exiting: true } : toast)));
  }, []);

  const remove = useCallback((id: number): void => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((variant: ToastVariant, message: string): number => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    setToasts((current) => [...current, { id, variant, message }]);
    return id;
  }, []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastStack toasts={toasts} onDismiss={dismiss} onRemove={remove} />
    </ToastContext.Provider>
  );
}

/** Hook: `const toast = useToast(); toast.show('success', t(RESOURCE_KEY))`. */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (context === null) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return context;
}

interface ToastStackProps {
  toasts: Array<ToastEntry & { exiting?: boolean }>;
  onDismiss: (id: number) => void;
  onRemove: (id: number) => void;
}

function ToastStack({ toasts, onDismiss, onRemove }: ToastStackProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="lms-toast-region" aria-live="polite">
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          entry={toast}
          dismissLabel={t('toast.dismiss')}
          onDismiss={onDismiss}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

interface ToastItemProps {
  entry: ToastEntry & { exiting?: boolean };
  dismissLabel: string;
  onDismiss: (id: number) => void;
  onRemove: (id: number) => void;
}

function ToastItem({ entry, dismissLabel, onDismiss, onRemove }: ToastItemProps): React.JSX.Element {
  const timeoutRef = useRef<number>();

  const restartTimer = useCallback((): void => {
    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => onDismiss(entry.id), AUTO_DISMISS_MS);
  }, [entry.id, onDismiss]);

  // Auto-dismiss 4s from appearance; restarts are not needed (§6).
  useEffect(() => {
    restartTimer();
    return () => window.clearTimeout(timeoutRef.current);
  }, [restartTimer]);

  // Finalize removal after the 120ms exit animation.
  useEffect(() => {
    if (!entry.exiting) {
      return undefined;
    }
    const timer = window.setTimeout(() => onRemove(entry.id), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [entry.exiting, entry.id, onRemove]);

  const Glyph = VARIANT_ICON[entry.variant];
  const classes = ['lms-toast', VARIANT_CLASS[entry.variant]];
  /** Exiting (120ms out-animation) toasts stop announcing: dropping the
   * `status` role + `aria-hidden` prevents screen readers from re-reading a
   * notification that is already leaving (the live region only announces
   * *new* statuses this way). */
  const exiting = entry.exiting === true;
  if (exiting) {
    classes.push('lms-toast--exiting');
  }

  return (
    <div
      role={exiting ? undefined : 'status'}
      aria-hidden={exiting || undefined}
      className={classes.join(' ')}
    >
      <Icon icon={Glyph} size="md" className="lms-toast__icon" />
      <span className="lms-toast__message">{entry.message}</span>
      <button
        type="button"
        className="lms-toast__dismiss"
        aria-label={dismissLabel}
        onClick={() => onDismiss(entry.id)}
      >
        <Icon icon={X} size="sm" />
      </button>
    </div>
  );
}
