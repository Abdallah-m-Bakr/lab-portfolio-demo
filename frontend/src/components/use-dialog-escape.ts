import { useEffect, useRef } from 'react';

/**
 * Esc-to-cancel semantics for the custom dialog overlays that are not built
 * on `ConfirmDialog` (payment dialog, line-items editor dialog, visitAt edit
 * dialog, customer form dialog). Phase 08 integration finding (A-08): Esc is
 * part of the established dialog contract since Phase 04 ("Esc = cancel with
 * no mutation"), yet these overlays lacked the keyboard path; this hook gives
 * them exactly ConfirmDialog's semantics — document-scoped keydown, cancels
 * with no network call, optional in-flight guard so a busy save is never
 * double-toggled, key press already handled once per dialog.
 */
export function useDialogEscape(options: {
  open: boolean;
  /** Called on Esc — the dialog's own cancel path (never mutates data). */
  onCancel: () => void;
  /** True while a mutation/inline action is in flight — Esc then does nothing. */
  guarded?: boolean;
}): void {
  const { open, guarded = false } = options;
  const cancelRef = useRef(options.onCancel);
  const guardedRef = useRef(guarded);
  cancelRef.current = options.onCancel;
  guardedRef.current = guarded;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      if (guardedRef.current) {
        return;
      }
      cancelRef.current();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
    // The active dialog's cancel path can change identity between renders
    // while open; the ref keeps it current without re-binding the listener
    // (same pattern as ConfirmDialog's [open, danger] effect).
  }, [open]);
}
