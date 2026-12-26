import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, cx } from "./ui/controls";
import { useAuth } from "../contexts/AuthContext";
import { apiErrorMessage } from "../lib/http";
import { isUser } from "../lib/roles";
import { fetchSavedJobs, saveJob, unsaveJob } from "../lib/savedJobsApi";
import { showToast } from "../lib/toastBus";

/** Saves or unsaves a job. Only candidates have saved jobs; nothing is rendered for anyone else. */
export function SaveJobButton({ jobId, title, labelled }: { jobId: string; title: string; labelled?: boolean }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  // isUser() treats a missing role as a candidate, so a visitor has to be ruled out first.
  const candidate = Boolean(user) && isUser(user?.role);
  const saved = useQuery({
    queryKey: ["savedJobs", "ids"],
    queryFn: async () => (await fetchSavedJobs(1, 100)).items.map((item) => item.jobId),
    enabled: candidate,
    staleTime: 60_000,
  });
  if (!candidate) return null;
  const isSaved = saved.data?.includes(jobId) ?? false;

  async function toggle() {
    setBusy(true);
    try {
      await (isSaved ? unsaveJob(jobId) : saveJob(jobId));
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("savedJobs.failed")) });
    }
    await queryClient.invalidateQueries({ queryKey: ["savedJobs"] });
    setBusy(false);
  }

  return (
    <Button
      variant={labelled ? "secondary" : "ghost"}
      block={labelled}
      icon="bookmark"
      className={cx("jp-save", !labelled && "jp-iconly", isSaved && "is-saved")}
      aria-pressed={isSaved}
      aria-label={labelled ? undefined : t("savedJobs.saveNamed", { title })}
      title={isSaved ? t("savedJobs.unsave") : t("savedJobs.save")}
      disabled={busy || saved.isPending}
      onClick={() => void toggle()}
    >
      {labelled ? (isSaved ? t("savedJobs.saved") : t("savedJobs.save")) : null}
    </Button>
  );
}
