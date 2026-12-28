import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, ButtonLink, EmptyState, Panel, SkeletonBlock } from "../components/ui";
import { CompanyAbout, CompanyFacts, CompanyJobs, CompanyProfileHero } from "../components/CompanyProfile";
import { fetchCompany } from "../lib/companyApi";
import { loadErrorMessage } from "../lib/http";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

/**
 * Public company profile at /companies/:id — the same hero, about, open jobs and facts the recruiter
 * workspace shows, read-only for candidates and guests.
 */
export default function CompanyPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();

  const companyQuery = useQuery({
    queryKey: ["company", id],
    queryFn: () => fetchCompany(id),
    enabled: !!id,
    retry: (count) => count < 1,
  });

  const company = companyQuery.data;
  useDocumentTitle(company ? company.name : t("company.documentTitle"));

  if (companyQuery.isPending) {
    return (
      <main className="jp-page">
        <SkeletonBlock height={320} label={t("company.loading")} />
      </main>
    );
  }

  if (companyQuery.isError) {
    return (
      <main className="jp-page jp-page--narrow">
        <Alert
          tone="error"
          action={
            <ButtonLink to="/jobs" variant="secondary">
              {t("jobs.detail.viewBoard")}
            </ButtonLink>
          }
        >
          {loadErrorMessage(companyQuery.error, t("company.loadWhat"))}
        </Alert>
      </main>
    );
  }

  if (!company) {
    return (
      <main className="jp-page jp-page--narrow">
        <EmptyState
          title={t("company.notFound")}
          action={<ButtonLink to="/jobs">{t("jobs.detail.viewBoard")}</ButtonLink>}
        />
      </main>
    );
  }

  const boardHref = `/jobs?q=${encodeURIComponent(company.name)}`;

  return (
    <main className="jp-page jp-company">
      <Link to="/jobs" className="jp-back">
        {t("company.backToBoard")}
      </Link>

      <CompanyProfileHero
        company={company}
        as="h1"
        actions={
          <ButtonLink to={boardHref} variant="secondary" icon="search">
            {t("company.findOnBoard")}
          </ButtonLink>
        }
      />

      <div className="jp-cprofile-grid">
        <div className="jp-cprofile-main">
          <CompanyAbout company={company} />
        </div>

        <aside className="jp-cprofile-side">
          <Panel title={t("company.facts")}>
            <CompanyFacts company={company} />
          </Panel>
        </aside>
      </div>

      <div className="jp-cprofile-jobs">
        <CompanyJobs companyId={company.id} companyName={company.name} />
      </div>
    </main>
  );
}
