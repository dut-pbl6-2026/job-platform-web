import { useState } from "react";
import { useTranslation } from "react-i18next";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { RecruiterShell } from "../components/RecruiterShell";
import { QueryState, TASK_STATUSES, TaskCard, useTaskLabels } from "../components/CollaborationPanels";
import { Checkbox, EmptyState, FilterChip, Pagination, Panel, cx } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatDayTime } from "../lib/dates";
import { fetchMyTasks } from "../lib/tasksApi";

const PAGE_SIZE = 20;

/** Tasks assigned to me across every application: a list to scan and the selected one to work on. */
export default function RecruiterTasksPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("collab.tasks.pageTitle"));
  const labels = useTaskLabels();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(0);
  const status = params.get("status") ?? "";
  const overdue = params.get("overdue") === "1";

  const tasks = useQuery({
    queryKey: ["collab", "tasks", status, overdue, page],
    queryFn: () => fetchMyTasks({ status: status || undefined, overdue: overdue || undefined, page, size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const items = tasks.data?.items ?? [];
  const selected = items.find((task) => task.id === params.get("task")) ?? items[0];

  function patch(next: Record<string, string>) {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged, { replace: true });
  }

  function filter(next: Record<string, string>) {
    setPage(0);
    patch({ ...next, task: "" });
  }

  return (
    <RecruiterShell title={t("collab.tasks.pageTitle")} lead={t("collab.tasks.pageLead")}>
      <div className="jp-taskfilters">
        <div className="jp-recruiter-filters" role="group" aria-label={t("collab.tasks.filterStatus")}>
          {["", ...TASK_STATUSES].map((value) => (
            <FilterChip key={value || "all"} pressed={status === value} onClick={() => filter({ status: value })}>
              {value ? labels.status(value) : t("collab.tasks.all")}
            </FilterChip>
          ))}
        </div>
        <Checkbox
          label={t("collab.tasks.overdueOnly")}
          checked={overdue}
          onChange={(event) => filter({ overdue: event.target.checked ? "1" : "" })}
        />
      </div>

      <QueryState query={tasks} />
      {tasks.data && items.length === 0 && (
        <Panel>
          <EmptyState title={t("collab.tasks.empty")}>{t("collab.tasks.emptyText")}</EmptyState>
        </Panel>
      )}
      {selected && (
        <div className="jp-split">
          <div className="jp-split-list">
            <table className="jp-table jp-tasktable">
              <thead>
                <tr>
                  <th scope="col">{t("collab.tasks.title")}</th>
                  <th scope="col">{t("collab.tasks.priorityLabel")}</th>
                  <th scope="col">{t("collab.tasks.due")}</th>
                  <th scope="col">{t("collab.tasks.filterStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((task) => (
                  <tr key={task.id} className={cx(task.id === selected.id && "is-active")}>
                    <td>
                      <button
                        type="button"
                        className="jp-rowbtn"
                        aria-current={task.id === selected.id ? "true" : undefined}
                        onClick={() => patch({ task: task.id })}
                      >
                        {task.title}
                      </button>
                    </td>
                    <td>{labels.priority(task.priority)}</td>
                    <td className={cx(task.isOverdue && "is-overdue")}>
                      {task.dueAtUtc ? formatDayTime(task.dueAtUtc) : "—"}
                    </td>
                    <td>{labels.status(task.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {tasks.data && tasks.data.total > PAGE_SIZE && (
              <Pagination page={page} totalPages={Math.ceil(tasks.data.total / PAGE_SIZE)} onPage={setPage} />
            )}
          </div>
          <aside className="jp-split-detail">
            <TaskCard key={selected.id} task={selected} readOnly={false} showApplication />
          </aside>
        </div>
      )}
    </RecruiterShell>
  );
}
