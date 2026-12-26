import { useEffect, useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "./controls";
import { Icon } from "./Icon";

// A confirmation can open over another dialog: the page stays locked until the last one closes.
let openModals = 0;

/**
 * Native <dialog> in modal mode: focus is trapped, Esc closes, and the browser paints the backdrop.
 * The card stays mounted while closed so a form keeps its state between openings.
 */
export function Modal({
  open,
  title,
  lead,
  onClose,
  children,
  footer,
  size = "md",
  role,
}: {
  open: boolean;
  title: string;
  lead?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "drawer";
  /** "alertdialog" for a confirmation the person has to answer. */
  role?: "alertdialog";
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal focuses the first control (the close button); a dialog can name a better start.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // A modal owns the viewport: hide the scrollbar of the page behind it, or the dialog body and
  // that page scrollbar appear side by side.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    openModals += 1;
    root.classList.add("jp-modal-open");
    return () => {
      openModals -= 1;
      if (openModals === 0) root.classList.remove("jp-modal-open");
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      role={role}
      className={cx("jp-modal", `is-${size}`)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Handled here, so the browser does not also fire `cancel`: one Esc is one close request. A
        // dialog that asks before closing (unsaved form) would otherwise get two and undo its own question.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop targets the dialog element itself, never the card.
        if (event.target !== ref.current) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="jp-modal-card">
        <header className="jp-modal-head">
          <div>
            <h2 className="jp-modal-title" id={titleId}>
              {title}
            </h2>
            {lead && <p className="jp-modal-lead">{lead}</p>}
          </div>
          <button type="button" className="jp-icon-btn" aria-label={t("common.close")} onClick={onClose}>
            <Icon name="x" size={20} />
          </button>
        </header>
        <div className="jp-modal-body">{children}</div>
        {footer && <footer className="jp-modal-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}
