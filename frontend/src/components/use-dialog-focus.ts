import { useEffect, type RefObject } from 'react';
import { FOCUSABLE_SELECTOR } from './ConfirmDialog';

/**
 * Dialog keyboard-focus contract for the custom overlays that are not built
 * on `ConfirmDialog` (customer form dialog; Phase 08 A-14 finding): on open,
 * focus moves INSIDE the dialog (first focusable node — over the title, its
 * first interactive control) and Tab wraps in a full cycle so the cycle never
 * escapes the dialog; on close, focus returns to the remembered opener.
 * Cancel semantics (Esc = cancel, guarded) live in `useDialogEscape`; this
 * hook is only about focus movement.
 */
export function useDialogFocus(options: { open: boolean; dialogRef: RefObject<HTMLElement | null> }): void {
  // The dialog node is always read through `ref.current` at effect/event time:
  // the ref object comes from the parent render and is stable, so the keyboard
  // listener can keep using it without re-binding on open-state changes.
  const { open, dialogRef } = options;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    /** Element to restore focus to on close (captured while opening). */
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusablesWithin = (dialog: HTMLElement): HTMLElement[] =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    const initialFocus = (dialog: HTMLElement): void => {
      (focusablesWithin(dialog)[0] ?? dialog).focus();
    };

    const dialog = dialogRef.current;
    if (dialog === null) {
      return undefined;
    }
    initialFocus(dialog);

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') {
        return;
      }
      const current = dialogRef.current;
      if (current === null) {
        return;
      }
      // Full-cycle trap: Tab moves to the next focusable inside the dialog,
      // Shift+Tab to the previous — wrapping from any position (A-14).
      const cycle = focusablesWithin(current);
      if (cycle.length === 0) {
        event.preventDefault();
        return;
      }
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
      opener?.focus();
    };
    // The trap depends only on open-state; the dialog node is read through
    // the ref object at event time without re-binding the listener. The ref
    // object identity is stable across renders (the parent owns it via
    // useRef), so listing it cannot re-fire the effect (same pattern as
    // ConfirmDialog's [open, danger] / useDialogEscape's [open] effects).
  }, [open, dialogRef]);
}
