import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useStageMove } from "./CollaborationExtras";
import { QueryState } from "./CollaborationPanels";
import { ActionMenu, ButtonLink, EmptyState, Panel, cx } from "./ui";
import { fetchPipelineStages } from "../lib/collaborationApi";
import { formatDate } from "../lib/dates";
import { useJobReadOnly } from "../lib/people";
import { STATUS_LABEL, type Application } from "../types/application";

/** Applicants in the job's own steps. Cards move by dragging, or with the card menu for keyboard users. */
export function StageBoard({ jobId, applications }: { jobId: string; applications: Application[] }) {
  const { t } = useTranslation();
  const stages = useQuery({ queryKey: ["collab", "stages", jobId], queryFn: () => fetchPipelineStages(jobId) });
  const readOnly = useJobReadOnly(jobId);
  const { busy, move } = useStageMove();
  const [dragging, setDragging] = useState<Application | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  if (!stages.data) return <QueryState query={stages} />;
  const setupHref = `/recruiter/jobs/${jobId}/team?tab=stages`;
  if (stages.data.length === 0) {
    return (
      <Panel>
        <EmptyState
          title={t("collab.stages.empty")}
          action={<ButtonLink to={setupHref}>{t("collab.stages.setup")}</ButtonLink>}
        >
          {t("collab.stages.emptyText")}
        </EmptyState>
      </Panel>
    );
  }

  const known = new Set(stages.data.map((stage) => stage.id));
  const columns = [
    { id: "", name: t("collab.stages.unset") },
    ...stages.data.map((stage) => ({ id: stage.id, name: stage.name })),
  ];
  const stageOf = (application: Application) =>
    application.pipelineStageId && known.has(application.pipelineStageId) ? application.pipelineStageId : "";

  function drop(stageId: string) {
    setHover(null);
    const application = dragging;
    setDragging(null);
    if (!application || !stageId || stageOf(application) === stageId) return;
    void move(application.id, stageId, application.pipelineStageId ?? null);
  }

  return (
    <>
      <p className="jp-stageboard-note">
        <Link className="jp-link" to={setupHref}>
          {t("collab.stages.setup")}
        </Link>
      </p>
      <div className="jp-stageboard">
        {columns.map((column) => {
          const cards = applications.filter((application) => stageOf(application) === column.id);
          return (
            <section
              key={column.id || "unset"}
              className={cx("jp-kanban-col", hover === column.id && "is-hover")}
              aria-label={column.name}
              onDragOver={(event) => {
                if (!dragging || !column.id) return;
                event.preventDefault();
                setHover(column.id);
              }}
              onDragLeave={() => setHover(null)}
              onDrop={(event) => {
                event.preventDefault();
                drop(column.id);
              }}
            >
              <header className="jp-kanban-head">
                <h2>{column.name}</h2>
                <span className="jp-kanban-count">{cards.length}</span>
              </header>
              <div className="jp-kanban-list">
                {cards.map((application) => {
                  const name = application.applicantName || application.applicantEmail || "";
                  return (
                    <article
                      key={application.id}
                      className="jp-cand-card"
                      draggable={!readOnly}
                      onDragStart={(event) => {
                        event.dataTransfer.setData("text/plain", application.id);
                        setDragging(application);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setHover(null);
                      }}
                    >
                      <div className="jp-cand-top">
                        <Link className="jp-cand-name jp-cand-id" to={`/recruiter/applications/${application.id}`}>
                          {name || t("recruiter.candidates.anonymous")}
                        </Link>
                        {!readOnly && (
                          <ActionMenu
                            label={t("collab.stages.moveOf", { name })}
                            disabled={busy}
                            items={stages.data
                              .filter((stage) => stage.id !== column.id)
                              .map((stage) => ({
                                label: t("collab.stages.moveToStage", { stage: stage.name }),
                                icon: "arrowRight" as const,
                                onSelect: () =>
                                  void move(application.id, stage.id, application.pipelineStageId ?? null),
                              }))}
                          />
                        )}
                      </div>
                      <p className="jp-cand-meta">
                        <span>{STATUS_LABEL[application.status]}</span>
                        <span>{formatDate(application.createdAt)}</span>
                      </p>
                    </article>
                  );
                })}
                {cards.length === 0 && <p className="jp-kanban-empty">{t("recruiter.candidates.columnEmpty")}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
