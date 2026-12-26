import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ApplicationStatusMark } from "./ui";
import { formatDate } from "../lib/dates";
import { locationLabel } from "../lib/labels";
import type { Application } from "../types/application";

export function ApplicationRow({ app }: { app: Application }) {
  const { t } = useTranslation();
  // app-svc stores the job's title on the application; it is missing only when the job was
  // removed from job-svc before the title could be kept. Company and place are unknown then too.
  const jobGone = !app.jobTitle?.trim();
  const company = app.companyName?.trim() || t("common.notProvided");
  return (
    <li className="jp-app-row">
      <div className="jp-row-main">
        <h3 className="jp-row-title">
          <Link to={`/applications/${app.id}`} className="jp-row-link">
            {jobGone ? t("applications.jobGone") : app.jobTitle}
          </Link>
        </h3>
        {jobGone ? null : (
          <p className="jp-row-company" title={company}>
            {company}
          </p>
        )}
      </div>
      <span className="jp-cell">
        {jobGone ? null : (
          <>
            <span className="jp-sr">{t("applications.srLocation")}</span>
            {locationLabel(app.location)}
          </>
        )}
      </span>
      <span className="jp-cell jp-cell--date">
        <span className="jp-sr">{t("applications.srDate")}</span>
        {formatDate(app.createdAt) || t("common.notProvided")}
      </span>
      <span className="jp-cell jp-cell--status">
        <span className="jp-sr">{t("applications.srStatus")}</span>
        <ApplicationStatusMark status={app.status} />
      </span>
    </li>
  );
}
