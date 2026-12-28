import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Board, ButtonLink, EmptyState, Icon, JobRow, Panel, SkeletonRows, StatusMark } from "./ui";
import { fetchCompanyJobs } from "../lib/companyApi";
import { loadErrorMessage } from "../lib/http";
import { companyInitials } from "../lib/jobsApi";
import { safeHttpUrl } from "../lib/safeUrl";
import type { CompanyDetail } from "../types/company";

const PAGE_SIZE = 20;

/** The company mark: uploaded logo when it is a safe http(s) URL, initials otherwise. */
export function CompanyLogo({
  name,
  logoUrl,
  previewUrl,
  size = "lg",
}: {
  name: string;
  logoUrl?: string | null;
  /** Local object URL of a logo picked in the editor, shown before it is uploaded. */
  previewUrl?: string | null;
  size?: "sm" | "lg";
}) {
  const logo = previewUrl ?? safeHttpUrl(logoUrl);
  const className = size === "sm" ? "jp-company-logo jp-company-logo--sm" : "jp-company-logo jp-cprofile-logo";
  return (
    <span className={className} aria-hidden="true">
      {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" /> : companyInitials(name)}
    </span>
  );
}

/**
 * The company profile header shared by the public page and the recruiter workspace: a cover band,
 * the mark overlapping it, the name with the verified mark, the one-line facts and the action buttons.
 */
export function CompanyProfileHero({
  company,
  as: Heading = "h2",
  actions,
}: {
  company: CompanyDetail;
  as?: "h1" | "h2";
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const meta = [company.industry, company.size, company.address]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
  const website = safeHttpUrl(company.website);
  return (
    <header className="jp-cprofile-hero">
      <div className="jp-cprofile-cover" aria-hidden="true" />
      <div className="jp-cprofile-hero-body">
        <CompanyLogo name={company.name} logoUrl={company.logoUrl} />
        <div className="jp-cprofile-heading">
          <div className="jp-cprofile-name-row">
            <Heading className="jp-cprofile-name">{company.name}</Heading>
            {company.verified && <StatusMark tone="success">{t("company.verified")}</StatusMark>}
          </div>
          <p className="jp-cprofile-meta">{meta || t("company.noFacts")}</p>
          {website && (
            <a className="jp-cprofile-site" href={website} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={14} />
              {company.website?.replace(/^https?:\/\//, "")}
            </a>
          )}
        </div>
        {actions && <div className="jp-cprofile-actions">{actions}</div>}
      </div>
    </header>
  );
}

/** Company facts as a definition list. Tax code is shown only in the recruiter workspace. */
export function CompanyFacts({ company, showTaxCode = false }: { company: CompanyDetail; showTaxCode?: boolean }) {
  const { t } = useTranslation();
  const website = safeHttpUrl(company.website);
  const facts: { label: string; value: ReactNode }[] = [];
  if (company.industry?.trim()) facts.push({ label: t("company.industry"), value: company.industry.trim() });
  if (company.size?.trim()) facts.push({ label: t("company.size"), value: company.size.trim() });
  if (company.address?.trim()) facts.push({ label: t("company.address"), value: company.address.trim() });
  if (showTaxCode && company.taxCode?.trim())
    facts.push({ label: t("company.taxCode"), value: company.taxCode.trim() });
  if (website) {
    facts.push({
      label: t("company.website"),
      value: (
        <a className="jp-link" href={website} target="_blank" rel="noopener noreferrer">
          {company.website}
        </a>
      ),
    });
  }
  return (
    <dl className="jp-kv">
      {facts.length > 0 ? (
        facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))
      ) : (
        <div>
          <dt>{t("company.facts")}</dt>
          <dd className="jp-muted">{t("common.notProvided")}</dd>
        </div>
      )}
    </dl>
  );
}

/** The "Giới thiệu" panel. */
export function CompanyAbout({ company }: { company: CompanyDetail }) {
  const { t } = useTranslation();
  return (
    <Panel title={t("company.about")}>
      {company.description?.trim() ? (
        <p className="jp-prose jp-cprofile-about">{company.description}</p>
      ) : (
        <p className="jp-muted">{t("company.noDescription")}</p>
      )}
    </Panel>
  );
}

/** The company's open jobs, as board rows with the same query whether the reader is the recruiter or a candidate. */
export function CompanyJobs({ companyId, companyName }: { companyId: string; companyName: string }) {
  const { t } = useTranslation();
  const jobsQuery = useQuery({
    queryKey: ["company", companyId, "jobs"],
    queryFn: () => fetchCompanyJobs(companyId, { page: 0, size: PAGE_SIZE }),
    enabled: !!companyId,
  });
  const jobs = jobsQuery.data;
  const boardHref = `/jobs?q=${encodeURIComponent(companyName)}`;
  return (
    <section className="jp-company-jobs" aria-labelledby="company-jobs">
      <div className="jp-cprofile-section-head">
        <h2 className="jp-h2" id="company-jobs">
          {t("company.jobsTitle")}
        </h2>
        {jobs && jobs.total > 0 && (
          <Link className="jp-link" to={boardHref}>
            {t("company.findOnBoard")}
          </Link>
        )}
      </div>
      {jobsQuery.isPending && <SkeletonRows rows={3} label={t("company.loadingJobs")} />}
      {jobsQuery.isError && (
        <Alert tone="error">
          {loadErrorMessage(jobsQuery.error, t("company.jobsWhat"))}{" "}
          <Link className="jp-link" to={boardHref}>
            {t("company.findOnBoard")}
          </Link>
        </Alert>
      )}
      {jobs === null && !jobsQuery.isError && (
        <Alert tone="info">
          {t("company.jobsUnavailable")}{" "}
          <Link className="jp-link" to={boardHref}>
            {t("company.findOnBoard")}
          </Link>
        </Alert>
      )}
      {jobs && jobs.items.length === 0 && (
        <EmptyState
          title={t("company.emptyJobs")}
          action={<ButtonLink to={boardHref}>{t("company.findOnBoard")}</ButtonLink>}
        />
      )}
      {jobs && jobs.items.length > 0 && (
        <Board label={t("company.jobsLabel")}>
          {jobs.items.map((job) => (
            <JobRow key={job.id} job={job} />
          ))}
        </Board>
      )}
    </section>
  );
}
