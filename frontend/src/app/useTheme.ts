import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'lms.theme';

function readStoredTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch (storageError) {
    console.warn('[theme] localStorage unavailable; default theme used', storageError);
  }
  return 'light';
}

function persistTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (storageError) {
    console.warn('[theme] could not persist theme preference', storageError);
  }
}

/**
 * Theme scaffold for Phase 01: toggles the `data-theme` attribute on `<html>`
 * (token sets in styles/tokens.css) and persists the choice (`lms.theme`,
 * DESIGN_SYSTEM §5). The full token system is built in Phase 04.
 */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      persistTheme(next);
      return next;
    });
  }, []);

  return { theme, toggleTheme };
}
