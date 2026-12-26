import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "./ui";
import { useAuth } from "../contexts/AuthContext";
import { readApplyDraft } from "../lib/applyDraft";

/**
 * The way back to an unfinished application, on the pages a candidate visits to fix what it sends.
 * `beforeReturn` saves pending changes; answering false keeps the candidate on the page.
 */
export function ApplyReturnBar({ beforeReturn }: { beforeReturn?: () => Promise<boolean> }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const draft = readApplyDraft(user?.id);
  if (!draft) return null;

  async function back(jobId: string) {
    setBusy(true);
    const ready = beforeReturn ? await beforeReturn() : true;
    setBusy(false);
    if (ready) navigate(`/jobs/${jobId}/apply`);
  }

  return (
    <div className="jp-apply-return">
      <p>{t("apply.cv.returnTo", { title: draft.jobTitle })}</p>
      <Button icon="arrowLeft" loading={busy} onClick={() => void back(draft.jobId)}>
        {t("apply.cv.return")}
      </Button>
    </div>
  );
}
