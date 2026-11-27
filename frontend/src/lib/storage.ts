/**
 * Safe localStorage wrapper (DEVELOPMENT_SYSTEM §4/§5 persistence pattern).
 *
 * Storage can be unavailable (private mode, disabled, quota) — callers must
 * never crash because of it: reads fall back to the provided default and
 * writes fail silently after a warned console note. Keys stay namespaced
 * (`lms.*`) and enumerated here to avoid scattered string literals.
 */
export const STORAGE_KEYS = {
  language: 'lms.lang',
  theme: 'lms.theme',
} as const;

export function readStoredString(key: string, allowed: readonly string[], fallback: string): string {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored !== null && allowed.includes(stored)) {
      return stored;
    }
    return fallback;
  } catch (storageError) {
    console.warn('[storage] localStorage read unavailable', storageError);
    return fallback;
  }
}

export function writeStoredString(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch (storageError) {
    console.warn('[storage] localStorage write unavailable', storageError);
  }
}
