import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ProfileSectionPanel, type SectionOps } from "./ProfileSections";
import { Alert, Button, Field, Input, Modal, Textarea } from "./ui";
import { addSkill, deleteSkill, updateMyProfile } from "../lib/profileApi";
import { apiErrorMessage } from "../lib/http";
import type { Profile, Skill } from "../types/profile";

/**
 * The profile fields a recruiter receives with an application, edited beside the apply flow so the
 * step, the chosen file and the letter stay where they are.
 */
export function ProfileDrawer({
  open,
  profile,
  userId,
  onClose,
  onChange,
}: {
  open: boolean;
  profile: Profile | undefined;
  userId: string;
  onClose: () => void;
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [headline, setHeadline] = useState("");
  const [phone, setPhone] = useState("");
  const [summary, setSummary] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start from what is saved each time the drawer opens, not from what was typed and dropped before.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a refetch while open must not overwrite typing.
  useEffect(() => {
    if (!open || !profile) return;
    setHeadline(profile.headline ?? "");
    setPhone(profile.phone ?? "");
    setSummary(profile.summary ?? "");
    setError(null);
  }, [open]);

  // profile-svc has no update route for skills.
  const skillOps: SectionOps = {
    create: (body) => addSkill(userId, body as Omit<Skill, "id">),
    remove: (id) => deleteSkill(userId, id),
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      // PUT /me replaces the whole record: the fields not shown here are sent back unchanged.
      await updateMyProfile(
        {
          fullName: profile.fullName,
          address: profile.address ?? "",
          avatarUrl: profile.avatarUrl ?? "",
          dateOfBirth: profile.dateOfBirth ?? "",
          headline,
          phone,
          summary,
        },
        userId,
      );
      await onChange();
      onClose();
    } catch (ex) {
      setError(apiErrorMessage(ex, t("profile.info.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      size="drawer"
      title={t("apply.profile.drawerTitle")}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="drawer-profile" loading={saving}>
            {saving ? t("profile.saving") : t("profile.info.save")}
          </Button>
        </>
      }
    >
      {open && profile && (
        <div className="jp-drawer-stack">
          <form id="drawer-profile" className="jp-drawer-form" onSubmit={save} noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            <Field id="drawer-headline" label={t("profile.info.headline")}>
              <Input
                value={headline}
                placeholder={t("profile.info.headlinePlaceholder")}
                onChange={(e) => setHeadline(e.target.value)}
              />
            </Field>
            <Field id="drawer-phone" label={t("profile.info.phone")}>
              <Input value={phone} inputMode="tel" autoComplete="tel" onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field id="drawer-summary" label={t("profile.info.summary")}>
              <Textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} />
            </Field>
          </form>
          <ProfileSectionPanel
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
        </div>
      )}
    </Modal>
  );
}
