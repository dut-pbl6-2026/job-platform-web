import { useTranslation } from "react-i18next";
import { normalizeLanguage, type Language } from "../../i18n";
import { cx } from "./controls";

/**
 * VI / EN toggle shown in every shell (public, auth, candidate and workspace). The active language
 * uses the amber band in both themes so its contrast never depends on the surface behind it.
 */
export function LanguageSwitcher({ tone = "light", className }: { tone?: "light" | "navy"; className?: string }) {
  const { t, i18n } = useTranslation();
  const current = normalizeLanguage(i18n.resolvedLanguage ?? i18n.language);

  function choose(language: Language) {
    if (language !== current) void i18n.changeLanguage(language);
  }

  return (
    <div
      className={cx("jp-lang", tone === "navy" && "jp-lang--navy", className)}
      role="group"
      aria-label={t("language.label")}
    >
      <button
        type="button"
        lang="vi"
        className={cx("jp-lang-btn", current === "vi" && "is-active")}
        aria-pressed={current === "vi"}
        title={t("language.vi")}
        onClick={() => choose("vi")}
      >
        VI
      </button>
      <button
        type="button"
        lang="en"
        className={cx("jp-lang-btn", current === "en" && "is-active")}
        aria-pressed={current === "en"}
        title={t("language.en")}
        onClick={() => choose("en")}
      >
        EN
      </button>
    </div>
  );
}
