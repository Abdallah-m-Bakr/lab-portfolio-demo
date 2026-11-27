/*
 * Bundled fonts (DESIGN_SYSTEM.md §3, A-02 / NFR-OFFLINE-001).
 *
 * Both families are self-hosted via @fontsource packages (OFL-1.1 licensed,
 * license-checked per TASK §4.2): the woff2 files are bundled into the build
 * output by Vite, so the app makes ZERO runtime requests to font/CDN origins.
 * Weights 400/500/600/700 are the only approved weights (§3).
 *
 * Font stack (see tokens.css --font-sans): Inter first for Latin runs
 * (English text and Western digits inside Arabic text), then IBM Plex Sans
 * Arabic for Arabic glyphs (A-02: "Inter to Latin runs; Arabic font applies
 * to ar").
 */
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';

/** Bundled-family identifiers, matched against the @font-face family names. */
export const FONT_FAMILIES = {
  latin: 'Inter',
  arabic: 'IBM Plex Sans Arabic',
} as const;
