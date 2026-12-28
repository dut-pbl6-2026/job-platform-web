import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { CompanyAbout, CompanyFacts, CompanyJobs, CompanyLogo, CompanyProfileHero } from "../components/CompanyProfile";
import { InviteCodesPanel } from "../components/InviteCodesPanel";
import { JoinRequestsPanel } from "../components/JoinRequestsPanel";
import { Tabs } from "../components/Tabs";
import { RecruiterShell } from "../components/RecruiterShell";
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  Field,
  Icon,
  Input,
  Panel,
  SkeletonBlock,
  Textarea,
} from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchMyCompany, updateCompany, uploadCompanyLogo } from "../lib/companyApi";
import { IMAGE_ACCEPT, IMAGE_MAX_KB, isSupportedImage, prepareLogoImage } from "../lib/imageUpload";
import { refreshJobListsLater } from "../lib/forgetJob";
import { apiErrorMessage, loadErrorMessage } from "../lib/http";
import { safeHttpUrl } from "../lib/safeUrl";
import type { CompanyDetail, CompanyUpdate } from "../types/company";

const LIMITS = {
  name: 256,
  taxCode: 20,
  logoUrl: 2048,
  website: 2048,
  address: 512,
  industry: 128,
  size: 64,
} as const;

type Form = {
  name: string;
  taxCode: string;
  logoUrl: string;
  website: string;
  description: string;
  address: string;
  industry: string;
  size: string;
};

function toForm(c: CompanyDetail): Form {
  return {
    name: c.name,
    taxCode: c.taxCode ?? "",
    logoUrl: c.logoUrl ?? "",
    website: c.website ?? "",
    description: c.description ?? "",
    address: c.address ?? "",
    industry: c.industry ?? "",
    size: c.size ?? "",
  };
}

type Tab = "info" | "invites" | "requests";

/**
 * /recruiter/company — the company profile as candidates see it (hero, about, open jobs, facts) with
 * an inline edit mode for the Company Admin. Invite codes and join requests stay one tab away for the
 * admin; Members read the same profile with the reason they cannot edit.
 */
export default function RecruiterCompanyPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("company.recruiterDocumentTitle"));
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["company", "mine", user?.id],
    queryFn: () => fetchMyCompany(user?.companyId),
    enabled: !!user,
    staleTime: 0,
  });

  const data = query.data;
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("tab");
  const tab: Tab = wanted === "invites" || wanted === "requests" ? wanted : "info";

  async function refresh() {
    // The public company page reads job-svc and reloads now; job lists show the name search-svc
    // stores, which job-svc re-publishes on a rename, so they reload once it has caught up.
    void queryClient.invalidateQueries({ queryKey: ["company"] });
    refreshJobListsLater(queryClient);
    await queryClient.invalidateQueries({ queryKey: ["company", "mine"] });
    setSaved(true);
    setEditing(false);
  }

  function selectTab(next: Tab) {
    setEditing(false);
    setParams(next === "info" ? {} : { tab: next }, { replace: true });
  }

  function startEdit() {
    setSaved(false);
    setParams({}, { replace: true });
    setEditing(true);
  }

  const company = data?.company;
  const admin = data?.isCompanyAdmin === true;

  return (
    <RecruiterShell title={t("company.recruiterTitle")} lead={t("company.recruiterLead")}>
      {query.isPending && <SkeletonBlock height={360} label={t("company.loading")} />}

      {query.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {query.isFetching ? t("jobs.retrying") : t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(query.error, t("company.mineWhat"))}
        </Alert>
      )}

      {data === null && !query.isError && (
        <EmptyState title={t("company.noCompanyTitle")}>{t("company.noCompanyText")}</EmptyState>
      )}

      {data && company && (
        <div className="jp-cprofile">
          {saved && <Alert tone="success">{t("company.saved")}</Alert>}

          <CompanyProfileHero
            company={company}
            actions={
              <>
                <ButtonLink to={`/companies/${company.id}`} variant="secondary" icon="external">
                  {t("company.viewPublic")}
                </ButtonLink>
                {admin && tab === "info" && !editing && (
                  <Button icon="pencil" onClick={startEdit}>
                    {t("company.edit")}
                  </Button>
                )}
              </>
            }
          />

          {!admin && (
            <Alert tone="info" className="jp-cprofile-alert">
              {t("company.memberReason")}
            </Alert>
          )}

          {admin ? (
            <Tabs<Tab>
              label={t("company.tabs.label")}
              items={[
                { key: "info", label: t("company.tabs.info") },
                { key: "invites", label: t("invite.navLabel") },
                { key: "requests", label: t("joinRequest.admin.navLabel") },
              ]}
              value={tab}
              onChange={selectTab}
            >
              {tab === "info" &&
                (editing ? (
                  <CompanyEditor company={company} onSaved={refresh} onCancel={() => setEditing(false)} />
                ) : (
                  <CompanyProfileView company={company} showTaxCode />
                ))}
              {tab === "invites" && <InviteCodesPanel />}
              {tab === "requests" && <JoinRequestsPanel />}
            </Tabs>
          ) : (
            <CompanyProfileView company={company} showTaxCode={false} />
          )}
        </div>
      )}
    </RecruiterShell>
  );
}

/** The read-only profile body: about, open jobs and the facts rail. */
function CompanyProfileView({ company, showTaxCode }: { company: CompanyDetail; showTaxCode: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="jp-cprofile-grid">
        <div className="jp-cprofile-main">
          <CompanyAbout company={company} />
        </div>
        <aside className="jp-cprofile-side">
          <Panel title={t("company.facts")}>
            <CompanyFacts company={company} showTaxCode={showTaxCode} />
          </Panel>
        </aside>
      </div>
      <div className="jp-cprofile-jobs">
        <CompanyJobs companyId={company.id} companyName={company.name} />
      </div>
    </>
  );
}

/** Inline editor: the form on the left, a live preview of the hero on the right. */
function CompanyEditor({
  company,
  onSaved,
  onCancel,
}: {
  company: CompanyDetail;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<Form>(() => toForm(company));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    },
    [logoPreview],
  );

  function set<K extends keyof Form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function pickLogo(file: File | null) {
    if (!file) return;
    if (!isSupportedImage(file)) {
      setLogoErr(t("company.logoTypeInvalid"));
      return;
    }
    setLogoErr(null);
    setLogoFile(file);
    setLogoPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
  }

  function clearLogo() {
    setLogoErr(null);
    setLogoFile(null);
    setLogoPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setForm((f) => ({ ...f, logoUrl: "" }));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = t("company.nameRequired");
    if (form.logoUrl.trim() && !safeHttpUrl(form.logoUrl)) next.logoUrl = t("company.urlInvalid");
    if (form.website.trim() && !safeHttpUrl(form.website)) next.website = t("company.urlInvalid");
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setServerErr(null);
    setLogoErr(null);
    try {
      let logoUrl = form.logoUrl.trim();
      if (logoFile) {
        try {
          logoUrl = await uploadCompanyLogo(company.id, await prepareLogoImage(logoFile));
        } catch (uploadError) {
          const code = uploadError instanceof Error ? uploadError.message : "";
          setLogoErr(
            code === "type"
              ? t("company.logoTypeInvalid")
              : code === "size"
                ? t("company.logoTooBig", { kb: IMAGE_MAX_KB })
                : apiErrorMessage(uploadError, t("company.logoUploadFailed")),
          );
          return;
        }
      }
      const payload: CompanyUpdate = {
        name: form.name.trim(),
        taxCode: form.taxCode.trim(),
        logoUrl,
        website: form.website.trim(),
        description: form.description.trim(),
        address: form.address.trim(),
        industry: form.industry.trim(),
        size: form.size.trim(),
      };
      await updateCompany(company.id, payload);
      setLogoFile(null);
      setLogoPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
      await onSaved();
    } catch (ex) {
      // Keep every field the user typed; only the message appears under the form.
      setServerErr(apiErrorMessage(ex, t("company.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  const previewMeta = [form.industry.trim(), form.size.trim(), form.address.trim()].filter(Boolean).join(" · ");

  return (
    <div className="jp-cprofile-edit">
      <Panel title={t("company.editTitle")}>
        {serverErr && (
          <Alert tone="error" className="jp-panel-alert">
            {serverErr}
          </Alert>
        )}
        <form className="jp-form-grid" onSubmit={save} noValidate>
          <Field id="company-name" label={t("company.name")} required error={errors.name}>
            <Input value={form.name} maxLength={LIMITS.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field id="company-tax" label={t("company.taxCode")} optional error={errors.taxCode}>
            <Input value={form.taxCode} maxLength={LIMITS.taxCode} onChange={(e) => set("taxCode", e.target.value)} />
          </Field>
          <Field id="company-industry" label={t("company.industry")} optional error={errors.industry}>
            <Input
              value={form.industry}
              maxLength={LIMITS.industry}
              onChange={(e) => set("industry", e.target.value)}
            />
          </Field>
          <Field id="company-size" label={t("company.size")} optional error={errors.size}>
            <Input value={form.size} maxLength={LIMITS.size} onChange={(e) => set("size", e.target.value)} />
          </Field>
          <Field
            id="company-address"
            label={t("company.address")}
            optional
            className="jp-field--wide"
            error={errors.address}
          >
            <Input value={form.address} maxLength={LIMITS.address} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <div className="jp-field jp-field--wide">
            <span className="jp-label jp-profile-avatar-label">
              {t("company.logoLabel")} <span className="jp-optional">{t("common.optional")}</span>
            </span>
            <div className="jp-avatar-actions">
              <Button
                type="button"
                variant="secondary"
                icon="upload"
                disabled={saving}
                onClick={() => logoInput.current?.click()}
              >
                {t("company.logoUpload")}
              </Button>
              {(logoPreview || form.logoUrl.trim()) && (
                <Button type="button" variant="ghost" icon="trash" disabled={saving} onClick={clearLogo}>
                  {t("company.logoRemove")}
                </Button>
              )}
              <input
                ref={logoInput}
                id="company-logo-file"
                className="jp-sr-only"
                type="file"
                accept={IMAGE_ACCEPT}
                tabIndex={-1}
                onChange={(e) => {
                  pickLogo(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </div>
            <p className="jp-hint">{t("company.logoUploadHint", { kb: IMAGE_MAX_KB })}</p>
            {logoErr && (
              <p className="jp-error" role="alert">
                <Icon name="alert" size={16} />
                {logoErr}
              </p>
            )}
          </div>
          <Field
            id="company-website"
            label={t("company.website")}
            optional
            className="jp-field--wide"
            error={errors.website}
            hint={t("company.websiteHint")}
          >
            <Input value={form.website} maxLength={LIMITS.website} onChange={(e) => set("website", e.target.value)} />
          </Field>
          <Field
            id="company-description"
            label={t("company.description")}
            optional
            className="jp-field--wide"
            error={errors.description}
          >
            <Textarea rows={6} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
          <div className="jp-form-actions jp-form-actions--sticky jp-field--wide">
            <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={saving}>
              {saving ? t("company.saving") : t("company.save")}
            </Button>
          </div>
        </form>
      </Panel>

      <aside className="jp-cprofile-side">
        <Panel title={t("company.previewTitle")}>
          <div className="jp-cprofile-preview">
            <CompanyLogo
              name={form.name.trim() || company.name}
              logoUrl={form.logoUrl.trim() || null}
              previewUrl={logoPreview}
            />
            <div className="jp-cprofile-preview-body">
              <p className="jp-cprofile-preview-name">{form.name.trim() || t("company.name")}</p>
              <p className="jp-muted jp-cprofile-preview-meta">{previewMeta || t("company.noFacts")}</p>
            </div>
          </div>
          <p className="jp-muted jp-cprofile-preview-note">{t("company.previewNote")}</p>
        </Panel>
      </aside>
    </div>
  );
}
