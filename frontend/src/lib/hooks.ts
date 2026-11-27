/** Tiny shared hooks used by base components (kept dependency-free). */
import { useEffect, useState } from 'react';

const DEFAULT_DEBOUNCE_MS = 300;

/**
 * Debounced value mirror (DESIGN_SYSTEM §7 SearchField: "debounce 300ms for
 * remote queries"). The live value re-renders immediately; the debounced copy
 * settles after the quiet period and is what callers use for remote fetches.
 */
export function useDebouncedValue<T>(value: T, delayMs: number = DEFAULT_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (delayMs <= 0) {
      setDebounced(value);
      return undefined;
    }
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
