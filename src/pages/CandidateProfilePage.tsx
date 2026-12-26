import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RichText } from "../components/RichText";
import { Alert, Button, EmptyState, PageHead, SkeletonBlock } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchPublicProfile } from "../lib/profileApi";
import { loadErrorMessage } from "../lib/http";
import { itemView, levelLabel, sectionName, type SectionKey } from "../lib/profileSections";
import { safeHttpUrl } from "../lib/safeUrl";
import type { Profile } from "../types/profile";

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

/** One section of dated or titled entries. Nothing is rendered for an empty one. */
function Entries({ section, title, items }: { section: SectionKey; title?: string; items: { id: string }[] }) {
  if (items.length === 0) return null;
  return (
    <section className="jp-cand-profile-section">
      <h3>{title ?? sectionName(section)}</h3>
      <ul className="jp-cand-timeline">
        {items.map((item) => {
          const view = itemView(section, item);
          const link = safeHttpUrl(view.url);
          return (
            <li key={item.id}>
              <strong>{view.title}</strong>
              {view.sub && <span>{view.sub}</span>}
              {view.meta && <span className="jp-muted">{view.meta}</span>}
              {link && (
                <a className="jp-item-link" href={link} target="_blank" rel="noopener noreferrer">
                  {view.url}
                </a>
              )}
              {view.description && <RichText text={view.description} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * A candidate's public profile, reachable from a recruiter's board. profile-svc answers with the public
 * DTO, so phone, address and date of birth are never part of this page.
 */
export default function CandidateProfilePage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  useDocumentTitle(t("candidateProfile.title"));

  const profile = useQuery({
    queryKey: ["profile", "public", id],
    queryFn: () => fetchPublicProfile(id),
    enabled: !!id,
  });
  const data: Profile | null | undefined = profile.data;
  const avatar = safeHttpUrl(data?.avatarUrl);
  const side = data && data.skills.length + data.languages.length + data.links.length > 0;
  const blank =
    data &&
    !side &&
    !data.summary &&
    [data.experiences, data.education, data.projects, data.certifications, data.awards, data.volunteer]
      .concat([data.publications, data.customSections])
      .every((list) => list.length === 0);

  return (
    <main className="jp-page">
      <PageHead title={t("candidateProfile.title")} lead={t("candidateProfile.lead")} />

      {profile.isPending && <SkeletonBlock height={320} label={t("candidateProfile.loading")} />}
      {profile.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={profile.isFetching} onClick={() => void profile.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(profile.error, t("candidateProfile.loadWhat"))}
        </Alert>
      )}
      {data === null && !profile.isError && (
        <EmptyState title={t("candidateProfile.empty")}>{t("candidateProfile.emptyText")}</EmptyState>
      )}

      {data && (
        <article className={side ? "jp-cand-profile has-side" : "jp-cand-profile"}>
          <header className="jp-cand-profile-head">
            <span className="jp-cand-profile-avatar" aria-hidden="true">
              {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" /> : initials(data.fullName)}
            </span>
            <div>
              <h2 className="jp-h2">{data.fullName}</h2>
              {data.headline && <p className="jp-cand-profile-headline">{data.headline}</p>}
            </div>
          </header>

          <div className="jp-cand-profile-main">
            {blank && <p className="jp-muted">{t("candidateProfile.emptyText")}</p>}
            {data.summary && (
              <section className="jp-cand-profile-section">
                <h3>{t("candidateProfile.summary")}</h3>
                <p className="jp-prose">{data.summary}</p>
              </section>
            )}
            <Entries section="experience" items={data.experiences} />
            <Entries section="projects" items={data.projects} />
            <Entries section="education" items={data.education} />
            <Entries section="certifications" items={data.certifications} />
            <Entries section="awards" items={data.awards} />
            <Entries section="volunteer" items={data.volunteer} />
            <Entries section="publications" items={data.publications} />
            {data.customSections.map((section) => (
              <Entries key={section.id} section="custom" title={section.title} items={section.entries} />
            ))}
          </div>

          {side && (
            <aside className="jp-cand-profile-side">
              {data.skills.length > 0 && (
                <section className="jp-cand-profile-section">
                  <h3>{t("candidateProfile.skills")}</h3>
                  <ul className="jp-cand-skills">
                    {data.skills.map((skill) => (
                      <li key={skill.id}>
                        <strong>{skill.name}</strong>
                        <span>
                          {t("profile.skills.meta", { level: skill.proficiency, years: skill.yearsOfExperience })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {data.languages.length > 0 && (
                <section className="jp-cand-profile-section">
                  <h3>{sectionName("languages")}</h3>
                  <ul className="jp-cand-skills">
                    {data.languages.map((language) => (
                      <li key={language.id}>
                        <strong>{language.name}</strong>
                        <span>{levelLabel(language.level)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <Entries section="links" items={data.links} />
            </aside>
          )}
        </article>
      )}
    </main>
  );
}
