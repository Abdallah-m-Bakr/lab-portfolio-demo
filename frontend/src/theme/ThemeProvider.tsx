import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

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

const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme: () => void;
} | null>(null);

/**
 * Theme provider (DESIGN_SYSTEM.md §5): applies the theme through the
 * `data-theme` attribute on `<html>` (token sets in theme/tokens.css), keeps
 * the preference persisted in `lms.theme`, and never duplicates components —
 * only token colors change between themes. index.html restores the value
 * before first paint to avoid a light/dark flash.
 *
 * During print the attribute is forced to the light token set (Phase 07 —
 * DR-46 companion of styles/print.css): dark surfaces would print as heavy
 * ink otherwise. The flip is token-pure — no hex values in code — and the
 * user preference is untouched afterwards.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const beforePrint = (): void => {
      document.documentElement.setAttribute('data-theme', 'light');
    };
    const afterPrint = (): void => {
      document.documentElement.setAttribute('data-theme', theme);
    };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      persistTheme(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Access to the theme state shell-wide (light/dark + persisted toggle). */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const context = useContext(ThemeContext);
  if (context === null) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
