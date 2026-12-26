import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "./ui";
import { STATUS_LABEL, type ApplicationStatus } from "../types/application";

/** A status change that ends the application: it is confirmed before it is sent. */
export type Decision = { id: string; name: string; next: "rejected" | "accepted" };

export function isDecision(next: ApplicationStatus): next is Decision["next"] {
  return next === "rejected" || next === "accepted";
}

/** The one confirmation for rejecting or accepting a candidate, from a menu, a table or the board. */
export function DecisionDialog({
  decision,
  busy,
  onConfirm,
  onClose,
}: {
  decision: Decision | null;
  busy: boolean;
  onConfirm: (decision: Decision) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const reject = decision?.next === "rejected";
  const name = decision?.name ?? "";
  return (
    <ConfirmDialog
      open={Boolean(decision)}
      tone={reject ? "danger" : "primary"}
      title={reject ? t("decision.rejectTitle", { name }) : t("decision.acceptTitle", { name })}
      confirmLabel={decision ? t("decision.confirm", { status: STATUS_LABEL[decision.next] }) : ""}
      busy={busy}
      onConfirm={() => decision && onConfirm(decision)}
      onClose={onClose}
    >
      <p>{reject ? t("decision.rejectBody") : t("decision.acceptBody")}</p>
    </ConfirmDialog>
  );
}
