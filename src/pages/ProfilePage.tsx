import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApplyReturnBar } from "../components/ApplyReturnBar";
import { CustomSectionPanels, ProfileSectionPanel, restOps, type SectionOps } from "../components/ProfileSections";
import { SectionForm } from "../components/SectionForm";
import { Icon, Alert, Button, Field, Input, PageHead, Panel, SkeletonBlock, Textarea } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import {
  addEducation,
  addExperience,
  addSkill,
  createSectionItem,
  deleteEducation,
  deleteExperience,
  deleteSkill,
  fetchMyProfile,
  updateEducation,
  updateExperience,
  updateMyProfile,
  uploadAvatar,
} from "../lib/profileApi";
import { IMAGE_ACCEPT, IMAGE_MAX_KB, isSupportedImage, prepareAvatarImage } from "../lib/imageUpload";
import { fetchMyCompany } from "../lib/companyApi";
import { isAdmin, isRecruiter } from "../lib/roles";
import { roleLabel } from "../lib/labels";
import { SECTION_FIELDS, sectionName, toBody } from "../lib/profileSections";
import { safeHttpUrl } from "../lib/safeUrl";
import type { Education, Profile, Skill, WorkExperience } from "../types/profile";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, loadErrorMessage } from "../lib/http";
import { queryKeys } from "../lib/queryClient";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

type Errors = Record<string, string>;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export default function ProfilePage() {
  const { t } = useTranslation();
  useDocumentTitle(t("profile.title"));
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const admin = isAdmin(user?.role);
  const recruiter = isRecruiter(user?.role);
  const query = useQuery({
    queryKey: queryKeys.profile(user?.id ?? ""),
    queryFn: () => fetchMyProfile(user!.id, user!.fullName),
    enabled: !!user,
    // Edits go through this page, so never show a cached copy from before them.
    staleTime: 0,
  });
  const company = useQuery({
    queryKey: ["company", "mine", user?.id],
    queryFn: () => fetchMyCompany(user?.companyId),
    enabled: !!user && recruiter,
    staleTime: 60_000,
  });

  const profile = query.data;
  const failure = query.isError ? loadErrorMessage(query.error, t("profile.loadWhat")) : null;

  /** After any change, ask the backend again so the page shows what was really saved. */
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: queryKeys.profile(user?.id ?? "") });
  }

  return (
    <main className="jp-page">
      <ApplyReturnBar />
      <PageHead title={t("profile.title")} />

      {query.isPending && <SkeletonBlock height={360} label={t("profile.loading")} />}

      {failure && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {query.isFetching ? t("jobs.retrying") : t("jobs.retry")}
            </Button>
          }
        >
          {failure}
        </Alert>
      )}

      {profile && user && (
        <div className="jp-profile-grid">
          {admin ? (
            <>
              <div className="jp-profile-main">
                <InfoPanel profile={profile} userId={user.id} fallbackName={user.fullName} onSaved={refresh} />
              </div>
              <div className="jp-profile-side">
                <AccountPanel email={user.email} role={user.role} showCompany={false} />
              </div>
            </>
          ) : (
            <ResumeSections
              info={<InfoPanel profile={profile} userId={user.id} fallbackName={user.fullName} onSaved={refresh} />}
              profile={profile}
              userId={user.id}
              onChange={refresh}
              note={recruiter ? t("profile.cvOptional") : null}
              account={
                <AccountPanel
                  email={user.email}
                  role={user.role}
                  companyName={company.data?.company.name}
                  showCompany={recruiter}
                />
              }
            />
          )}
        </div>
      )}
    </main>
  );
}

/** What a recruiter reads first. Counted from the profile as saved; each missing item links to its place. */
function Completeness({ profile }: { profile: Profile }) {
  const { t } = useTranslation();
  const items = [
    { label: t("profile.completeness.headline"), done: Boolean(profile.headline?.trim()), target: "sec-info" },
    { label: t("profile.completeness.phone"), done: Boolean(profile.phone?.trim()), target: "sec-info" },
    { label: t("profile.completeness.summary"), done: Boolean(profile.summary?.trim()), target: "sec-info" },
    { label: t("profile.experience.title"), done: profile.experiences.length > 0, target: "sec-experience" },
    { label: t("profile.education.title"), done: profile.education.length > 0, target: "sec-education" },
    { label: t("profile.skills.title"), done: profile.skills.length > 0, target: "sec-skills" },
  ];
  const done = items.filter((item) => item.done).length;
  if (done === items.length) return null;
  return (
    <Panel title={t("profile.completeness.title", { done, total: items.length })}>
      <progress className="jp-progress" max={items.length} value={done} aria-hidden="true" />
      <ul className="jp-missing">
        {items
          .filter((item) => !item.done)
          .map((item) => (
            <li key={item.label}>
              <button
                type="button"
                className="jp-textbtn"
                onClick={() => document.getElementById(item.target)?.scrollIntoView({ behavior: "smooth" })}
              >
                <Icon name="plus" size={14} />
                {item.label}
              </button>
            </li>
          ))}
      </ul>
    </Panel>
  );
}

/** Sections a profile may not have: shown once they hold something or the user asks for them. */
const OPTIONAL_MAIN = ["projects", "certifications", "awards", "volunteer", "publications"] as const;
const OPTIONAL_SIDE = ["languages", "links"] as const;
type OptionalSection = (typeof OPTIONAL_MAIN)[number] | (typeof OPTIONAL_SIDE)[number];

function ResumeSections({
  profile,
  userId,
  onChange,
  info,
  note,
  account,
}: {
  profile: Profile;
  userId: string;
  onChange: () => Promise<void>;
  info: ReactNode;
  note: string | null;
  account: ReactNode;
}) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState<OptionalSection[]>([]);
  const [newCustom, setNewCustom] = useState(false);
  const shown = (key: OptionalSection) => profile[key].length > 0 || opened.includes(key);
  const hidden = [...OPTIONAL_MAIN, ...OPTIONAL_SIDE].filter((key) => !shown(key));

  function open(key: OptionalSection) {
    setOpened((list) => [...list, key]);
    requestAnimationFrame(() => document.getElementById(`sec-${key}`)?.scrollIntoView({ block: "nearest" }));
  }

  const panel = (key: OptionalSection) =>
    shown(key) && (
      <ProfileSectionPanel
        key={key}
        id={`sec-${key}`}
        section={key}
        items={profile[key]}
        ops={restOps(key)}
        onChange={onChange}
        initiallyOpen={opened.includes(key) && profile[key].length === 0}
      />
    );

  const experienceOps: SectionOps = {
    create: (body) => addExperience(userId, body as Omit<WorkExperience, "id">),
    update: (id, body) => updateExperience(userId, id, body as Omit<WorkExperience, "id">),
    remove: (id) => deleteExperience(userId, id),
  };
  const educationOps: SectionOps = {
    create: (body) => addEducation(userId, body as Omit<Education, "id">),
    update: (id, body) => updateEducation(userId, id, body as Omit<Education, "id">),
    remove: (id) => deleteEducation(userId, id),
  };
  // profile-svc has no update route for skills.
  const skillOps: SectionOps = {
    create: (body) => addSkill(userId, body as Omit<Skill, "id">),
    remove: (id) => deleteSkill(userId, id),
  };

  return (
    <>
      <div className="jp-profile-main">
        <div id="sec-info">{info}</div>
        {note && <p className="jp-profile-note jp-muted">{note}</p>}
        <ProfileSectionPanel
          id="sec-experience"
          section="experience"
          title={t("profile.experience.title")}
          items={profile.experiences}
          ops={experienceOps}
          onChange={onChange}
          emptyText={t("profile.experience.empty")}
          submitLabel={t("profile.experience.save")}
        />
        <ProfileSectionPanel
          id="sec-education"
          section="education"
          title={t("profile.education.title")}
          items={profile.education}
          ops={educationOps}
          onChange={onChange}
          emptyText={t("profile.education.empty")}
          submitLabel={t("profile.education.save")}
        />
        {OPTIONAL_MAIN.map(panel)}
        <CustomSectionPanels sections={profile.customSections} onChange={onChange} />
      </div>

      <div className="jp-profile-side">
        <Completeness profile={profile} />
        <ProfileSectionPanel
          id="sec-skills"
          section="skills"
          title={t("profile.skills.title")}
          items={profile.skills}
          ops={skillOps}
          onChange={onChange}
          emptyText={t("profile.skills.empty")}
          submitLabel={t("profile.skills.save")}
          deleteLabel={(name) => t("profile.skills.deleteLabel", { name })}
          addDefaults={{ yearsOfExperience: 1 }}
        />
        {OPTIONAL_SIDE.map(panel)}
        <Panel title={t("sections.addTitle")} className="jp-addpanel">
          <p className="jp-muted">{t("sections.addLead")}</p>
          <div className="jp-addpanel-list">
            {hidden.map((key) => (
              <Button key={key} variant="secondary" icon="plus" onClick={() => open(key)}>
                {sectionName(key)}
              </Button>
            ))}
            <Button
              variant="secondary"
              icon="plus"
              aria-expanded={newCustom}
              onClick={() => setNewCustom((value) => !value)}
            >
              {t("sections.customNew")}
            </Button>
          </div>
          {newCustom && (
            <SectionForm
              fields={[{ ...SECTION_FIELDS.custom[0], max: 100, wide: true }]}
              initial={{ title: "" }}
              submitLabel={t("sections.save")}
              failure={t("sections.saveFailed")}
              onCancel={() => setNewCustom(false)}
              onSubmit={async (values) => {
                await createSectionItem("custom-sections", toBody([SECTION_FIELDS.custom[0]], values));
                await onChange();
                setNewCustom(false);
              }}
            />
          )}
        </Panel>
        {account}
      </div>
    </>
  );
}

/** Email, role and (for recruiters) the company, all read-only. */
function AccountPanel({
  email,
  role,
  companyName,
  showCompany,
}: {
  email: string;
  role: string;
  companyName?: string;
  showCompany: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Panel title={t("profile.account.title")}>
      <dl className="jp-kv">
        <div>
          <dt>{t("profile.account.email")}</dt>
          <dd>{email}</dd>
        </div>
        <div>
          <dt>{t("profile.account.role")}</dt>
          <dd>{roleLabel(role)}</dd>
        </div>
        {showCompany && (
          <div>
            <dt>{t("profile.account.company")}</dt>
            <dd>
              {companyName ? (
                <Link className="jp-link" to="/recruiter/company">
                  {companyName}
                </Link>
              ) : (
                <span className="jp-muted">{t("common.notProvided")}</span>
              )}
            </dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}

/* Personal information --------------------------------------------------------------------------- */

function InfoPanel({
  profile,
  userId,
  fallbackName,
  onSaved,
}: {
  profile: Profile;
  userId: string;
  fallbackName: string;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [form, setForm] = useState(() => formFrom(profile, fallbackName));
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarErr, setAvatarErr] = useState<string | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    },
    [avatarPreview],
  );

  function formFrom(p: Profile, name: string) {
    return {
      fullName: p.fullName || name,
      headline: p.headline || "",
      phone: p.phone || "",
      address: p.address || "",
      avatarUrl: p.avatarUrl || "",
      dateOfBirth: (p.dateOfBirth || "").slice(0, 10),
      summary: p.summary || "",
    };
  }

  function startEdit() {
    setForm(formFrom(profile, fallbackName));
    setErrors({});
    setServerErr(null);
    setAvatarFile(null);
    setAvatarPreview(null);
    setAvatarErr(null);
    setSaved(false);
    setEditing(true);
  }

  function pickAvatar(file: File | null) {
    if (!file) return;
    if (!isSupportedImage(file)) {
      setAvatarErr(t("profile.info.avatarTypeInvalid"));
      return;
    }
    setAvatarErr(null);
    setAvatarFile(file);
    setAvatarPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
  }

  function clearAvatar() {
    setAvatarErr(null);
    setAvatarFile(null);
    setAvatarPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setForm((f) => ({ ...f, avatarUrl: "" }));
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    const name = form.fullName.trim();
    if (name.length < 2) {
      setErrors({ fullName: t("profile.info.nameTooShort") });
      return;
    }
    setErrors({});
    setAvatarErr(null);
    setSaving(true);
    setServerErr(null);
    try {
      let avatarUrl = form.avatarUrl.trim();
      if (avatarFile) {
        try {
          avatarUrl = await uploadAvatar(await prepareAvatarImage(avatarFile));
        } catch (uploadError) {
          const code = uploadError instanceof Error ? uploadError.message : "";
          setAvatarErr(
            code === "type"
              ? t("profile.info.avatarTypeInvalid")
              : code === "size"
                ? t("profile.info.avatarTooBig", { kb: IMAGE_MAX_KB })
                : apiErrorMessage(uploadError, t("profile.info.avatarUploadFailed")),
          );
          return;
        }
      }
      await updateMyProfile({ ...form, fullName: name, avatarUrl }, userId);
      setAvatarFile(null);
      setAvatarPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
      await onSaved();
      setEditing(false);
      setSaved(true);
    } catch (ex) {
      setServerErr(apiErrorMessage(ex, t("profile.info.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  const avatar = safeHttpUrl(profile.avatarUrl);
  const editAvatar = avatarPreview ?? safeHttpUrl(form.avatarUrl);

  const rows: [string, ReactNode][] = [
    [t("profile.info.headline"), profile.headline],
    [t("profile.info.phone"), profile.phone],
    [t("profile.info.address"), profile.address],
    [t("profile.info.dob"), formatDate(profile.dateOfBirth)],
  ];

  return (
    <Panel
      title={t("profile.info.title")}
      actions={
        !editing ? (
          <Button variant="secondary" icon="pencil" onClick={startEdit}>
            {t("profile.info.edit")}
          </Button>
        ) : undefined
      }
    >
      {saved && !editing && (
        <Alert tone="success" className="jp-panel-alert">
          {t("profile.info.saved")}
        </Alert>
      )}

      {!editing ? (
        <>
          <div className="jp-profile-identity">
            <span className="jp-profile-avatar" aria-hidden="true">
              {avatar ? (
                <img src={avatar} alt="" referrerPolicy="no-referrer" />
              ) : (
                initials(profile.fullName || fallbackName)
              )}
            </span>
            <div>
              <strong>{profile.fullName || fallbackName}</strong>
              {profile.headline && <span className="jp-muted">{profile.headline}</span>}
            </div>
          </div>
          <dl className="jp-kv">
            {rows.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd className={value ? undefined : "jp-muted"}>{value || t("common.notProvided")}</dd>
              </div>
            ))}
          </dl>
          <div className="jp-kv-summary">
            <h3 className="jp-label">{t("profile.info.summary")}</h3>
            {profile.summary?.trim() ? (
              <p className="jp-prose">{profile.summary}</p>
            ) : (
              <p className="jp-muted">{t("common.notProvided")}</p>
            )}
          </div>
        </>
      ) : (
        <form className="jp-form-grid" onSubmit={save} noValidate>
          {serverErr && (
            <Alert tone="error" className="jp-field--wide">
              {serverErr}
            </Alert>
          )}
          <div className="jp-profile-avatar-edit jp-field--wide">
            <span className="jp-profile-avatar" aria-hidden="true">
              {editAvatar ? (
                <img src={editAvatar} alt="" referrerPolicy="no-referrer" />
              ) : (
                initials(form.fullName || fallbackName)
              )}
            </span>
            <div className="jp-profile-avatar-field">
              <span className="jp-label jp-profile-avatar-label">
                {t("profile.info.avatar")} <span className="jp-optional">{t("common.optional")}</span>
              </span>
              <div className="jp-avatar-actions">
                <Button
                  type="button"
                  variant="secondary"
                  icon="upload"
                  disabled={saving}
                  onClick={() => avatarInput.current?.click()}
                >
                  {t("profile.info.avatarUpload")}
                </Button>
                {editAvatar && (
                  <Button type="button" variant="ghost" icon="trash" disabled={saving} onClick={clearAvatar}>
                    {t("profile.info.avatarRemove")}
                  </Button>
                )}
                <input
                  ref={avatarInput}
                  id="profile-avatar-file"
                  className="jp-sr-only"
                  type="file"
                  accept={IMAGE_ACCEPT}
                  tabIndex={-1}
                  onChange={(e) => {
                    pickAvatar(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </div>
              <p className="jp-hint">{t("profile.info.avatarUploadHint", { kb: IMAGE_MAX_KB })}</p>
              {avatarErr && (
                <p className="jp-error" role="alert">
                  <Icon name="alert" size={16} />
                  {avatarErr}
                </p>
              )}
            </div>
          </div>
          <Field id="profile-name" label={t("profile.info.fullName")} required error={errors.fullName}>
            <Input value={form.fullName} maxLength={128} autoComplete="name" onChange={set("fullName")} />
          </Field>
          <Field id="profile-headline" label={t("profile.info.headline")} optional>
            <Input
              value={form.headline}
              placeholder={t("profile.info.headlinePlaceholder")}
              onChange={set("headline")}
            />
          </Field>
          <Field id="profile-phone" label={t("profile.info.phone")} optional>
            <Input value={form.phone} inputMode="tel" autoComplete="tel" onChange={set("phone")} />
          </Field>
          <Field id="profile-dob" label={t("profile.info.dob")} optional>
            <Input type="date" value={form.dateOfBirth} autoComplete="bday" onChange={set("dateOfBirth")} />
          </Field>
          <Field id="profile-address" label={t("profile.info.address")} optional className="jp-field--wide">
            <Input value={form.address} autoComplete="street-address" onChange={set("address")} />
          </Field>
          <Field id="profile-summary" label={t("profile.info.summary")} optional className="jp-field--wide">
            <Textarea rows={4} value={form.summary} onChange={set("summary")} />
          </Field>
          <div className="jp-form-actions jp-form-actions--sticky jp-field--wide">
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
              {t("profile.info.cancel")}
            </Button>
            <Button type="submit" loading={saving}>
              {saving ? t("profile.saving") : t("profile.info.save")}
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
