import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  Field,
  Icon,
  Panel,
  SkeletonBlock,
  Textarea,
  WizardSteps,
  cx,
} from "../components/ui";
import { ApplyBuilderCv, CvPreviewDialog } from "../components/ApplyBuilderCv";
import { ProfileDrawer } from "../components/ProfileDrawer";
import { FocusShell } from "../layouts/FocusShell";
import { useAuth } from "../contexts/AuthContext";
import { isUser } from "../lib/roles";
import { fetchJobById } from "../lib/jobsApi";
import { CV_ACCEPT, CV_MAX_BYTES, submitApplication, validateCvFile } from "../lib/applicationsApi";
import { fetchMyProfile } from "../lib/profileApi";
import { apiErrorCode, apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { queryKeys } from "../lib/queryClient";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useMyApplication } from "../hooks/useMyApplications";
import { useBuilderCv } from "../hooks/useBuilderCv";
import { clearApplyDraft, readApplyDraft, saveApplyDraft, type CvSource } from "../lib/applyDraft";

// Internal signal only: the page renders its own translated copy for this case, so the message is not shown.
class JobNotFoundError extends Error {
  constructor() {
    super("Job not found or removed.");
  }
}

const COVER_MAX = 4000;
const LAST_STEP = 1;

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`
    : `${(bytes / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} MB`;
}

type SubmitError = { message: string; kind: "closed" | "other" };

/**
 * Applying is a focused two-step task in its own shell: (1) the CV and an optional letter, beside the
 * profile that goes with them; (2) review and send. The CV is the builder's PDF (the default when the
 * builder has content) or an uploaded file. Both steps have the same frame, so nothing jumps
 * and the primary action is always on screen. Job title and company stay in the top bar.
 */
export default function ApplyPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const pickRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef<HTMLHeadingElement>(null);
  // What was typed before a detour to the CV builder.
  const [draft] = useState(() => readApplyDraft(user?.id, id));
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(draft?.file ?? null);
  const [cover, setCover] = useState(draft?.cover ?? "");
  const [chosenSource, setSource] = useState<CvSource | null>(draft?.source ?? null);
  const [previewing, setPreviewing] = useState(false);
  const [fileErr, setFileErr] = useState<string | null>(null);
  // The file app-svc refused for its content; the same one is not sent twice.
  const [refusedFile, setRefusedFile] = useState<File | null>(null);
  const [submitErr, setSubmitErr] = useState<SubmitError | null>(null);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sent, setSent] = useState<{ fileName: string } | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Same key as the detail page: arriving from there reuses the loaded job.
  // A failed load (network, 5xx) is not "job not found": fetchJobById returns null only on 404.
  const jobQuery = useQuery({
    queryKey: queryKeys.job(id || ""),
    queryFn: async () => {
      const found = await fetchJobById(id!);
      if (!found) throw new JobNotFoundError();
      return found;
    },
    enabled: !!id,
    retry: (count, e) => !(e instanceof JobNotFoundError) && count < 1,
    // A job cached by the detail page may have closed or gone since: check again on arrival.
    staleTime: 0,
  });
  const queryClient = useQueryClient();
  const job = jobQuery.data;
  const notFound = jobQuery.error instanceof JobNotFoundError;
  const loadErr = !jobQuery.isError || notFound ? null : loadErrorMessage(jobQuery.error, t("apply.loadWhat"));

  const profile = useQuery({
    queryKey: queryKeys.profile(user?.id ?? ""),
    queryFn: () => fetchMyProfile(user!.id, user!.fullName),
    enabled: !!user && isUser(user.role),
    staleTime: 30_000,
  });
  const mine = useMyApplication(job?.id);
  const builder = useBuilderCv(user && isUser(user.role) ? user.id : undefined, chosenSource !== "upload");
  // Until the candidate chooses: the builder CV when it has content, otherwise a file. Null while unknown.
  const source: CvSource | null = chosenSource ?? (builder.cv.isPending ? null : builder.filled ? "builder" : "upload");
  const builderFile = builder.pdf.data && builder.pdf.data.size <= CV_MAX_BYTES ? builder.pdf.data : null;
  const cvFile = source === "builder" ? (builder.filled ? builderFile : null) : file;
  const preparing = source === null || (source === "builder" && builder.filled && builder.pdf.isPending);

  useDocumentTitle(job ? t("apply.documentTitleWithJob", { title: job.title }) : t("apply.documentTitle"));

  // The success screen replaces the form: move focus to its heading so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (sent) doneRef.current?.focus();
  }, [sent]);

  // Each step is a new screen: move focus to its heading rather than leaving it on the button just pressed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: step is the trigger; the effect only moves focus.
  useEffect(() => {
    if (!sent) stepRef.current?.focus({ preventScroll: true });
  }, [step, sent]);

  const jobHref = `/jobs/${id}`;
  const dirty = Boolean(file || cover.trim()) && !sent && !duplicate;

  const exit = (
    <Button variant="ghost" icon="x" onClick={() => (dirty ? setLeaving(true) : leave())}>
      {t("apply.exit")}
    </Button>
  );
  const summary = job ? (
    <>
      <strong>{job.title}</strong>
      <span>{job.company.name}</span>
    </>
  ) : undefined;

  function leave() {
    clearApplyDraft();
    navigate(jobHref);
  }

  /** A state that replaces the form: centred in the same shell. */
  function notice(content: ReactNode) {
    return (
      <FocusShell summary={summary} exit={exit}>
        <div className="jp-focus-notice">{content}</div>
      </FocusShell>
    );
  }

  if (sent && job) {
    return notice(
      <Panel className="jp-apply-done">
        <Icon name="checkCircle" size={32} className="jp-apply-done-icon" />
        <h1 className="jp-h1" ref={doneRef} tabIndex={-1}>
          {t("apply.doneTitle")}
        </h1>
        <dl className="jp-apply-sent">
          <div>
            <dt>{t("apply.position")}</dt>
            <dd>{job.title}</dd>
          </div>
          <div>
            <dt>{t("apply.company")}</dt>
            <dd>{job.company.name}</dd>
          </div>
          <div>
            <dt>{t("apply.cvSent")}</dt>
            <dd>{sent.fileName}</dd>
          </div>
        </dl>
        <div className="jp-apply-done-actions">
          <ButtonLink to="/applications">{t("apply.viewMyApplications")}</ButtonLink>
          <ButtonLink variant="secondary" to="/jobs">
            {t("apply.findOthers")}
          </ButtonLink>
        </div>
      </Panel>,
    );
  }

  if (jobQuery.isPending || mine.checking) {
    return notice(<SkeletonBlock height={420} label={t("apply.loading")} />);
  }

  if (notFound) {
    return notice(
      <EmptyState
        title={t("jobs.detail.notFound")}
        action={<ButtonLink to="/jobs">{t("jobs.detail.viewBoard")}</ButtonLink>}
      />,
    );
  }

  if (loadErr || !job) {
    return notice(
      <Alert
        tone="error"
        action={
          <Button variant="secondary" loading={jobQuery.isFetching} onClick={() => void jobQuery.refetch()}>
            {jobQuery.isFetching ? t("jobs.retrying") : t("jobs.retry")}
          </Button>
        }
      >
        {loadErr ?? t("apply.loadFallback")}
      </Alert>,
    );
  }

  if (duplicate || mine.applicationId) {
    const to = mine.applicationId ? `/applications/${mine.applicationId}` : "/applications";
    return notice(
      <EmptyState title={t("apply.duplicate")} action={<ButtonLink to={to}>{t("apply.viewSubmitted")}</ButtonLink>} />,
    );
  }

  // Closed or taken down since the board was loaded: say so before the candidate fills anything in.
  if (job.status !== "active") {
    return notice(
      <EmptyState title={t("apply.jobClosed")} action={<ButtonLink to="/jobs">{t("apply.findOthers")}</ButtonLink>} />,
    );
  }

  const currentJob = job;
  const steps = [{ title: t("apply.wizard.documentsTitle") }, { title: t("apply.wizard.reviewTitle") }];

  const profileValue = profile.data;
  const missing = profileValue
    ? [
        !(profileValue.headline ?? "").trim() && t("apply.profile.headline"),
        !(profileValue.summary ?? "").trim() && t("apply.profile.summary"),
        !(profileValue.phone ?? "").trim() && t("apply.profile.phone"),
        profileValue.skills.length === 0 && t("apply.profile.skills"),
      ].filter((value): value is string => Boolean(value))
    : [];

  function keepDraft() {
    if (!user) return;
    saveApplyDraft({
      userId: user.id,
      jobId: currentJob.id,
      jobTitle: currentJob.title,
      cover,
      file,
      source: chosenSource,
    });
  }

  function choose(next: CvSource) {
    setSource(next);
    setFileErr(null);
    setSubmitErr(null);
  }

  function pick(f: File | null) {
    if (f) setSource("upload");
    setFile(f);
    setFileErr(f ? validateCvFile(f) : null);
    setSubmitErr(null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) pick(f);
  }

  function checkCv(): string | null {
    if (source === "builder") return cvFile ? null : t("apply.cv.chooseError");
    if (file && file === refusedFile) return t("cv.unreadable");
    return validateCvFile(file);
  }

  function goNext() {
    const fe = checkCv();
    setFileErr(fe);
    if (fe) {
      (source === "builder" ? document.getElementById("apply-source-builder") : dropRef.current)?.focus();
      return;
    }
    setStep(LAST_STEP);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitErr(null);
    if (step !== LAST_STEP) {
      goNext();
      return;
    }
    if (!cvFile || !user || validateCvFile(cvFile)) {
      setStep(0);
      return;
    }

    setSending(true);
    try {
      await submitApplication({
        jobId: currentJob.id,
        coverLetter: cover.trim() || undefined,
        cvFile,
        applicantId: user.id,
      });
      clearApplyDraft();
      setSent({ fileName: cvFile.name });
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
    } catch (ex: unknown) {
      // app-svc answers 409 both for a job that stopped accepting applications and for a second one.
      const code = apiErrorCode(ex);
      if (code === "INVALID_CV_FILE" && source === "upload") {
        // Its content is not what the name says: only another file helps, so go back to the file field.
        setRefusedFile(cvFile);
        setFileErr(t("cv.unreadable"));
        setStep(0);
      } else if (code === "JOB_NOT_ACCEPTING_APPLICATIONS") {
        setSubmitErr({ message: t("apply.jobClosed"), kind: "closed" });
        void queryClient.invalidateQueries({ queryKey: queryKeys.job(currentJob.id) });
      } else if (code === "ALREADY_APPLIED") {
        setDuplicate(true);
        void queryClient.invalidateQueries({ queryKey: ["applications"] });
      } else if (httpStatus(ex) === 409) {
        // An app-svc without error codes: do not claim either reason.
        setSubmitErr({ message: t("apply.conflict"), kind: "other" });
      } else {
        setSubmitErr({ message: apiErrorMessage(ex, t("apply.submitFailed")), kind: "other" });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <FocusShell summary={summary} exit={exit}>
      <h1 className="jp-sr">{t("apply.documentTitleWithJob", { title: job.title })}</h1>
      <WizardSteps steps={steps} current={step} label={t("apply.wizard.label")} />

      <form className="jp-panel jp-focus-card" onSubmit={onSubmit} noValidate>
        <div className="jp-focus-body">
          {submitErr && (
            <Alert
              tone="error"
              action={
                submitErr.kind === "closed" ? (
                  <ButtonLink variant="secondary" to="/jobs">
                    {t("apply.findOthers")}
                  </ButtonLink>
                ) : undefined
              }
            >
              {submitErr.message}
            </Alert>
          )}

          {step === 0 && (
            <div className="jp-apply-cols">
              <section className="jp-apply-docs" aria-labelledby="apply-step-documents">
                <h2 className="jp-wizard-title" id="apply-step-documents" ref={stepRef} tabIndex={-1}>
                  {t("apply.documents.title")}
                </h2>

                <fieldset className="jp-seg-field">
                  <legend className="jp-label">{t("apply.cv.sourceLabel")}</legend>
                  <div className="jp-seg">
                    {(["builder", "upload"] as const).map((key) => (
                      <button
                        key={key}
                        id={`apply-source-${key}`}
                        type="button"
                        aria-pressed={source === key}
                        className={cx("jp-seg-btn", source === key && "is-on")}
                        onClick={() => choose(key)}
                      >
                        {t(`apply.cv.${key}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                {source !== "upload" && (
                  <>
                    <ApplyBuilderCv builder={builder} onPreview={() => setPreviewing(true)} onLeave={keepDraft} />
                    {fileErr && (
                      <p className="jp-error" role="alert">
                        <Icon name="alert" size={16} />
                        {fileErr}
                      </p>
                    )}
                  </>
                )}

                {source === "upload" && (
                  <>
                    <Field id="apply-cv" label={t("apply.cvLabel")} required hint={t("apply.cvHint")} error={fileErr}>
                      <button
                        ref={dropRef}
                        type="button"
                        className={cx("jp-drop", dragging && "is-dragging", fileErr && "is-error", file && "has-file")}
                        onClick={() => pickRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={onDrop}
                      >
                        <Icon name={file ? "file" : "upload"} size={24} />
                        <span className="jp-drop-text">
                          <strong>{file ? file.name : t("apply.chooseCv")}</strong>
                          <span>
                            {file ? t("apply.changeFile", { size: fileSize(file.size) }) : t("apply.dropHint")}
                          </span>
                        </span>
                      </button>
                    </Field>
                    {file && (
                      <Button variant="ghost" icon="trash" className="jp-apply-remove" onClick={() => pick(null)}>
                        {t("apply.removeFile")}
                      </Button>
                    )}
                    {!file && builder.cv.data && !builder.filled && (
                      <ButtonLink variant="ghost" to="/cv" onClick={keepDraft} className="jp-apply-remove">
                        {t("apply.cv.createHint")}
                      </ButtonLink>
                    )}
                  </>
                )}
                {/* Outside the choice, so a file can be dropped in or set whichever side is showing. */}
                <input
                  ref={pickRef}
                  type="file"
                  accept={CV_ACCEPT}
                  hidden
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    pick(e.target.files?.[0] ?? null);
                    // Picking the same file again after a rejection must still fire onChange.
                    e.target.value = "";
                  }}
                />

                <Field id="apply-cover" label={t("apply.coverLabel")} optional className="jp-apply-cover">
                  <Textarea
                    id="apply-cover"
                    rows={3}
                    maxLength={COVER_MAX}
                    placeholder={t("apply.coverPlaceholder")}
                    value={cover}
                    onChange={(e) => setCover(e.target.value)}
                  />
                </Field>
              </section>

              <aside className="jp-apply-profile" aria-label={t("apply.profile.title")}>
                <div className="jp-apply-profile-head">
                  <h3 className="jp-label">{t("apply.profile.title")}</h3>
                  {profileValue && (
                    <Button variant="ghost" icon="pencil" onClick={() => setEditing(true)}>
                      {t("apply.profile.edit")}
                    </Button>
                  )}
                </div>

                {profile.isPending && <SkeletonBlock height={160} label={t("apply.profile.loading")} />}
                {profile.isError && (
                  <Alert
                    tone="warning"
                    action={
                      <Button variant="secondary" loading={profile.isFetching} onClick={() => void profile.refetch()}>
                        {t("jobs.retry")}
                      </Button>
                    }
                  >
                    {t("apply.profile.loadError")}
                  </Alert>
                )}

                {profileValue && (
                  <>
                    <div className="jp-profile-review-head">
                      <span className="jp-profile-avatar" aria-hidden="true">
                        {profileValue.fullName.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <div className="jp-profile-review-id">
                        <strong>{profileValue.fullName || user?.fullName}</strong>
                        {profileValue.headline && <span>{profileValue.headline}</span>}
                      </div>
                    </div>
                    <ul className="jp-apply-contact">
                      <li>
                        <Icon name="mail" size={16} />
                        {user?.email}
                      </li>
                      {profileValue.phone && (
                        <li>
                          <Icon name="phone" size={16} />
                          {profileValue.phone}
                        </li>
                      )}
                    </ul>
                    {profileValue.skills.length > 0 && (
                      <p className="jp-apply-clamp">{profileValue.skills.map((skill) => skill.name).join(" · ")}</p>
                    )}
                    {profileValue.summary && <p className="jp-apply-clamp jp-muted">{profileValue.summary}</p>}

                    {missing.length > 0 ? (
                      <div className="jp-apply-missing">
                        <span>{t("apply.profile.missingTitle")}</span>
                        <ul>
                          {missing.map((label) => (
                            <li key={label}>{label}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p className="jp-profile-complete">
                        <Icon name="checkCircle" size={16} />
                        {t("apply.profile.complete")}
                      </p>
                    )}
                  </>
                )}
              </aside>
            </div>
          )}

          {step === LAST_STEP && (
            <section className="jp-apply-review" aria-labelledby="apply-step-review">
              <h2 className="jp-wizard-title" id="apply-step-review" ref={stepRef} tabIndex={-1}>
                {t("apply.review.title")}
              </h2>
              <div className="jp-apply-cols">
                <dl className="jp-review-list">
                  <div>
                    <dt>{t("apply.position")}</dt>
                    <dd>{currentJob.title}</dd>
                  </div>
                  <div>
                    <dt>{t("apply.company")}</dt>
                    <dd>{currentJob.company.name}</dd>
                  </div>
                  <div>
                    <dt>{t("apply.review.candidate")}</dt>
                    <dd>{profileValue?.fullName || user?.fullName}</dd>
                  </div>
                  <div>
                    <dt>{t("apply.profile.email")}</dt>
                    <dd>{user?.email}</dd>
                  </div>
                  <div>
                    <dt>{t("apply.cvLabel")}</dt>
                    <dd className="jp-apply-cv-sent">
                      <span>{cvFile?.name}</span>
                      {source === "builder" && (
                        <>
                          <span className="jp-muted">{t("apply.cv.builder")}</span>
                          <Button variant="ghost" icon="eye" onClick={() => setPreviewing(true)}>
                            {t("apply.cv.preview")}
                          </Button>
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
                <div className="jp-apply-letter">
                  <h3 className="jp-label">{t("apply.coverLabel")}</h3>
                  <p>{cover.trim() || <span className="jp-muted">{t("apply.review.coverEmpty")}</span>}</p>
                </div>
              </div>
            </section>
          )}
        </div>

        <div className="jp-focus-foot">
          {step === LAST_STEP && (
            <Button variant="secondary" icon="arrowLeft" disabled={sending} onClick={() => setStep(0)}>
              {t("apply.back")}
            </Button>
          )}
          {step === LAST_STEP && <p className="jp-focus-note">{t("apply.review.final")}</p>}
          {step < LAST_STEP ? (
            <Button key="next" type="button" loading={preparing} onClick={goNext} iconEnd="arrowRight">
              {t("apply.next")}
            </Button>
          ) : (
            <Button key="submit" type="submit" loading={sending} className="jp-apply-submit">
              {sending ? t("apply.submitting") : t("apply.submit")}
            </Button>
          )}
        </div>
      </form>

      {user && (
        <ProfileDrawer
          open={editing}
          profile={profileValue}
          userId={user.id}
          onClose={() => setEditing(false)}
          onChange={async () => {
            // The builder CV is assembled from the profile.
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: queryKeys.profile(user.id) }),
              queryClient.invalidateQueries({ queryKey: queryKeys.cv }),
            ]);
          }}
        />
      )}
      <CvPreviewDialog file={builderFile} open={previewing} onClose={() => setPreviewing(false)} />
      <ConfirmDialog
        open={leaving}
        title={t("apply.leaveTitle")}
        confirmLabel={t("apply.exit")}
        cancelLabel={t("apply.stay")}
        onConfirm={leave}
        onClose={() => setLeaving(false)}
      >
        <p>{t("apply.leaveBody")}</p>
      </ConfirmDialog>
    </FocusShell>
  );
}
