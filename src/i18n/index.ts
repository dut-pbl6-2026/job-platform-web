import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import vi from "./locales/vi.json";
import en from "./locales/en.json";

export const LANGUAGE_STORAGE_KEY = "vialo.lang";
export type Language = "vi" | "en";

export function normalizeLanguage(value: string | null | undefined): Language {
  return value?.toLowerCase().startsWith("en") ? "en" : "vi";
}

/** The chosen interface language survives reloads; anything unreadable falls back to Vietnamese. */
export function readStoredLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored) return normalizeLanguage(stored);
  } catch {
    // Storage can be blocked in private mode; fall back to Vietnamese.
  }
  return "vi";
}

function applyDocumentLanguage(language: string) {
  document.documentElement.lang = normalizeLanguage(language);
}

/**
 * UI copy lives in `locales/vi.json` (source of truth for keys) and `locales/en.json` (English).
 * Inline resources make initialisation synchronous, so `t()` works at import time as well as in render.
 */
const initial = readStoredLanguage();
applyDocumentLanguage(initial);

void i18n.use(initReactI18next).init({
  resources: { vi: { translation: vi }, en: { translation: en } },
  lng: initial,
  fallbackLng: "vi",
  supportedLngs: ["vi", "en"],
  // React escapes output already; escaping again would turn "&" in a company name into "&amp;".
  interpolation: { escapeValue: false },
  // No Suspense boundary in the app, and resources are bundled, so never suspend.
  react: { useSuspense: false },
});

i18n.on("languageChanged", (language) => {
  const next = normalizeLanguage(language);
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Persisting is best-effort; the switch still applies for this visit.
  }
  applyDocumentLanguage(next);
});

export default i18n;
