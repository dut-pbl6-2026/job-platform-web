import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router-dom";
import { ActivityFeed } from "../components/CollaborationExtras";
import { ChecklistTemplatesPanel, HiringTeamsPanel, PipelineStagesPanel } from "../components/JobCollaborationPanels";
import { RecruiterShell } from "../components/RecruiterShell";
import { Tabs } from "../components/Tabs";
import { Alert, BackLink, Panel } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchJobById } from "../lib/jobsApi";
import { useJobReadOnly } from "../lib/people";

const KEYS = ["teams", "stages", "templates", "activity"] as const;
type Key = (typeof KEYS)[number];

/** How one job is hired for: who is on it, the steps applicants go through, checklists and history. */
export default function RecruiterJobTeamPage() {
  const { t } = useTranslation();
  const { jobId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab: Key = KEYS.find((key) => key === params.get("tab")) ?? "teams";
  const job = useQuery({ queryKey: ["job", jobId], queryFn: () => fetchJobById(jobId), staleTime: 60_000 });
  const readOnly = useJobReadOnly(jobId);
  const title = job.data?.title ?? t("collab.job.title");
  useDocumentTitle(`${t("collab.job.title")} — ${title}`);

  return (
    <RecruiterShell
      title={title}
      lead={t("collab.job.lead")}
      back={<BackLink to="/recruiter/jobs">{t("collab.job.back")}</BackLink>}
    >
      {readOnly && <Alert tone="info">{t("collab.readOnly")}</Alert>}
      <Tabs
        label={t("collab.job.title")}
        items={KEYS.map((key) => ({ key, label: t(`collab.job.tabs.${key}`) }))}
        value={tab}
        onChange={(key) => setParams({ tab: key }, { replace: true })}
      >
        {tab === "teams" && <HiringTeamsPanel jobId={jobId} readOnly={readOnly} />}
        {tab === "stages" && <PipelineStagesPanel jobId={jobId} readOnly={readOnly} />}
        {tab === "templates" && <ChecklistTemplatesPanel jobId={jobId} readOnly={readOnly} />}
        {tab === "activity" && (
          <Panel className="jp-narrow-panel">
            <ActivityFeed scope="jobs" id={jobId} />
          </Panel>
        )}
      </Tabs>
    </RecruiterShell>
  );
}
