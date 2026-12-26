import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "./Modal";
import { Button } from "./controls";
import { Alert } from "./feedback";

/**
 * The one confirmation for actions that remove, reject or end something. A native modal dialog: focus
 * is trapped, Esc and the backdrop cancel, focus returns to the control that opened it, and it starts
 * on "cancel" so a stray Enter never does the damage. While the request runs it cannot be dismissed.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel,
  tone = "danger",
  busy = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Nothing is rendered until first asked for, so a long list carries no hidden dialogs. It then stays
  // mounted, which lets the browser return focus when it closes.
  const [asked, setAsked] = useState(open);
  if (open && !asked) setAsked(true);
  if (!asked) return null;
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal
      open={open}
      size="sm"
      role="alertdialog"
      title={title}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" data-autofocus disabled={busy} onClick={close}>
            {cancelLabel ?? t("common.cancel")}
          </Button>
          <Button variant={tone} loading={busy} onClick={onConfirm}>
            {busy && busyLabel ? busyLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="jp-confirm-body">
        {children}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Modal>
  );
}
