import type { ReactNode } from "react";
import { ScrollToTop } from "../components/ScrollToTop";
import { BrandLogo } from "../components/ui/Brand";
import { LanguageSwitcher } from "../components/ui/LanguageSwitcher";

/**
 * The shell of a one-task flow (applying): no site navigation, one line saying what the task is, and
 * one way out. It is exactly the viewport tall; the content fits inside it and the page never scrolls.
 * The logo is not a link, so the exit button is the only way to leave (and it can ask first).
 */
export function FocusShell({
  summary,
  exit,
  children,
}: {
  summary?: ReactNode;
  exit?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="jp-focus">
      <ScrollToTop />
      <header className="jp-focus-bar">
        <span className="jp-focus-mark">
          <BrandLogo />
        </span>
        <div className="jp-focus-summary">{summary}</div>
        <LanguageSwitcher />
        {exit}
      </header>
      <main className="jp-focus-main">{children}</main>
    </div>
  );
}
