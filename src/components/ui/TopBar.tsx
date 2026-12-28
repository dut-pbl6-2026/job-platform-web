import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { isAdmin, isRecruiter, isUser } from "../../lib/roles";
import { AccountMenu } from "./AccountMenu";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NotificationBell } from "../NotificationBell";
import { Icon } from "./Icon";
import { DevTag, cx } from "./controls";
import { BrandLogo } from "./Brand";

type Item = { to: string; label: string; match: (path: string) => boolean; dev?: boolean };

/**
 * The navy public shell bar. The active item carries the amber band (amber means "where you are").
 * Below 768px the nav and account actions fold into a disclosure menu. Profile is reached from the
 * avatar menu, never from this nav. `compact` is the signed-in candidate header: no register CTA.
 */
export function TopBar({ compact = false }: { compact?: boolean }) {
  const { isAuthenticated, user } = useAuth();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);

  // A route change closes the mobile menu. Adjusting state during render avoids an effect.
  if (pathname !== menuPath) {
    setMenuPath(pathname);
    setOpen(false);
  }

  const items: Item[] = [{ to: "/jobs", label: t("nav.jobs"), match: (p) => p === "/jobs" || p.startsWith("/jobs/") }];
  if (isAuthenticated && isRecruiter(user?.role)) {
    items.push({
      to: "/recruiter",
      label: t("nav.recruit"),
      match: (p) => p === "/recruiter" || p.startsWith("/recruiter/"),
    });
  }
  if (isAuthenticated && isUser(user?.role)) {
    items.push({ to: "/saved-jobs", label: t("nav.savedJobs"), match: (p) => p.startsWith("/saved-jobs") });
    items.push({ to: "/applications", label: t("nav.myApplications"), match: (p) => p.startsWith("/applications") });
    items.push({ to: "/interviews", label: t("nav.interviews"), match: (p) => p.startsWith("/interviews") });
    items.push({ to: "/cv", label: t("nav.createCv"), match: (p) => p.startsWith("/cv") });
  }
  if (isAuthenticated && isAdmin(user?.role)) {
    items.push({ to: "/admin", label: t("nav.admin"), match: (p) => p.startsWith("/admin") });
  }

  return (
    <header
      className={cx(
        "jp-shell on-navy",
        open && "is-open",
        compact && "jp-shell--compact",
        isAuthenticated && "jp-shell--authed",
      )}
    >
      <div className="jp-shell-bar">
        <Link to="/" className="jp-mark" aria-label={t("nav.homeLabel")}>
          <BrandLogo />
        </Link>

        <nav id="jp-nav" className="jp-nav" aria-label={t("nav.mainLabel")}>
          {items.map((item) => (
            <NavLink
              key={item.label}
              to={item.to}
              className={() => cx("jp-nav-link", item.match(pathname) && "is-active")}
              aria-current={item.match(pathname) ? "page" : undefined}
            >
              {item.label}
              {item.dev && <DevTag />}
            </NavLink>
          ))}
        </nav>

        <div className="jp-shell-actions">
          <LanguageSwitcher tone="navy" />
          {!isAuthenticated ? (
            <>
              <Link className="jp-shell-btn jp-shell-btn--line" to="/register">
                {t("nav.register")}
              </Link>
              <Link className="jp-shell-btn jp-shell-btn--fill" to="/login">
                {t("nav.login")}
              </Link>
            </>
          ) : (
            <>
              {isUser(user?.role) && (
                <Link className="jp-bell-btn on-navy" to="/inbox" aria-label={t("accountMenu.inbox")}>
                  <Icon name="inbox" size={20} />
                </Link>
              )}
              <NotificationBell onNavy />
              <AccountMenu onNavy />
            </>
          )}
        </div>

        <button
          type="button"
          className="jp-shell-menu"
          aria-expanded={open}
          aria-controls="jp-nav"
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name={open ? "x" : "menu"} size={22} />
          <span>{t("nav.menu")}</span>
        </button>
      </div>
    </header>
  );
}
