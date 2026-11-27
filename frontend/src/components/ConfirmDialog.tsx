import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './Button';
import './dialog.css';

/**
 * ConfirmDialog (DESIGN_SYSTEM §7 / SRS FR-UI-004, A-06): reusable
 * confirmation dialog. Overlay 60% black via the `--color-overlay` token,
 * radius 12, max-w 480px, title + explicit effect text, Confirm
 * (primary/danger) at the inline start, Cancel (outline) trailing.
 * Semantics: Esc = cancel, overlay click = cancel, focus trapped inside,
 * initial focus = Cancel for danger actions (spec) else Confirm, focus
 * restored to the opener on close. Cancel never mutates data.
 */

export interface ConfirmDialogProps {
  open: boolean;
  /** Dialog title text (caller-localized). */
  title: string;
  /** Explicit effect/body description text (caller-localized). */
  body: string;
  /** Label for the confirming action (caller-localized). */
  confirmLabel: string;
  /** Label for the cancel action (caller-localized). */
  cancelLabel: string;
  /** Danger variant: confirm button uses the destructive red variant. */
  danger?: boolean;
  /** Cancel path (Esc / overlay click / cancel button) — NO mutation. */
  onCancel: () => void;
  /** Confirm path — runs the described action. */
  onConfirm: () => void;
}

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** §6 exit duration for dialogs-out (120ms) before unmount. */
const EXIT_MS = 120;

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps): React.JSX.Element | null {
  const titleId = useId();
  const bodyId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  /** Element to restore focus to on close (captured when opening). */
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  /** Exit-animation flag: keeps the node mounted for the 120ms out-time. */
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);

  /** One guarded exit path so a second Esc/click during the exit doesn't
   * re-trigger callbacks while the parent already flipped `open`. */
  const exit = (callback: () => void): void => {
    if (closingRef.current) {
      return;
    }
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      closingRef.current = false;
      callback();
    }, EXIT_MS);
  };

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    closingRef.current = false;
    setClosing(false);
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusables = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);
    // DOM order: [Confirm, Cancel] → danger initials on Cancel (index 1),
    // otherwise the Confirm button (index 0).
    const initialIndex = danger ? 1 : 0;
    if (focusables.length === 1 && initialIndex === 1) {
      focusables[0]?.focus();
    } else {
      focusables[initialIndex]?.focus();
    }
    document.body.classList.add('lms-dialog-scroll-lock');

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        exit(onCancel);
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const dialog = dialogRef.current;
      if (dialog === null) {
        return;
      }
      const cycle = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (cycle.length === 0) {
        event.preventDefault();
        return;
      }
      // Full-cycle trap: Tab moves to the next focusable inside the dialog,
      // Shift+Tab to the previous — wrapping from any position (A-06/A-10).
      const currentIndex = cycle.indexOf(document.activeElement as HTMLElement);
      const direction = event.shiftKey ? -1 : 1;
      const nextIndex =
        currentIndex === -1
          ? direction === 1
            ? 0
            : cycle.length - 1
          : (((currentIndex + direction) % cycle.length) + cycle.length) % cycle.length;
      event.preventDefault();
      cycle[nextIndex]?.focus();
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.classList.remove('lms-dialog-scroll-lock');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, danger]);

  // Restore the opener's focus after the dialog unmounts.
  useEffect(() => {
    if (!open) {
      const restorer = restoreFocusRef.current;
      restoreFocusRef.current = null;
      window.setTimeout(() => restorer?.focus(), 0);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={closing ? 'lms-dialog__overlay lms-dialog__overlay--closing' : 'lms-dialog__overlay'}
      data-testid="dialog-overlay"
      onMouseDown={(event) => event.preventDefault()}
      onClick={closingRef.current ? undefined : () => exit(onCancel)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className={closing ? 'lms-dialog lms-dialog--closing' : 'lms-dialog'}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="lms-dialog__title">
          {title}
        </h2>
        <p id={bodyId} className="lms-dialog__body">
          {body}
        </p>
        <div className="lms-dialog__actions">
          <Button variant={danger ? 'danger' : 'primary'} onClick={() => onConfirm()}>
            {confirmLabel}
          </Button>
          <span className="lms-dialog__spacer" aria-hidden="true" />
          <Button variant="outline" onClick={() => exit(onCancel)}>
            {cancelLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
