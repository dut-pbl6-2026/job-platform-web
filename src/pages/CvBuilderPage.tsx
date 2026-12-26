import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApplyReturnBar } from "../components/ApplyReturnBar";
import { CvContentTab } from "../components/CvContentTab";
import { CvLayoutTab, DEFAULT_STYLE, type CvLayout } from "../components/CvLayoutTab";
import { PdfViewer } from "../components/PdfViewer";
import { Alert, Button, EmptyState, PageHead, SkeletonBlock, cx } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import {
  exportCv,
  fetchCv,
  fetchCvSupplements,
  fetchCvTemplates,
  updateCvConfig,
  type CvExportFormat,
} from "../lib/cvApi";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { queryKeys } from "../lib/queryClient";
import { showToast } from "../lib/toastBus";
import type { CvData, CvStyle, CvSupplement, CvTemplateCatalog } from "../types/cv";

type Preview =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; data: ArrayBuffer; stamp: string }
  | { status: "error"; message: string };

function parseStyle(raw: string): CvStyle {
  try {
    const parsed = JSON.parse(raw) as Partial<CvStyle>;
    return {
      accent: typeof parsed.accent === "string" ? parsed.accent : DEFAULT_STYLE.accent,
      fontSizePt: typeof parsed.fontSizePt === "number" ? parsed.fontSizePt : DEFAULT_STYLE.fontSizePt,
      marginCm: typeof parsed.marginCm === "number" ? parsed.marginCm : DEFAULT_STYLE.marginCm,
    };
  } catch {
    return DEFAULT_STYLE;
  }
}

const savedLayout = (cv: CvData): CvLayout => ({
  templateCode: cv.template.code,
  locale: cv.locale,
  style: parseStyle(cv.template.styleJson),
  order: cv.sectionOrder,
});

/** Everything a rendered PDF depends on: when it changes, the preview on screen is out of date. */
const stampOf = (cv: CvData) => JSON.stringify([cv.locale, cv.template, cv.sectionOrder, cv.personal, cv.sections]);

export default function CvBuilderPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("cvBuilder.documentTitle"));

  const cvQuery = useQuery({ queryKey: queryKeys.cv, queryFn: fetchCv, staleTime: 0 });
  const supplements = useQuery({ queryKey: queryKeys.cvSupplements, queryFn: fetchCvSupplements, staleTime: 0 });
  const templates = useQuery({
    queryKey: queryKeys.cvTemplates,
    queryFn: fetchCvTemplates,
    staleTime: Number.POSITIVE_INFINITY,
  });

  if (cvQuery.data && supplements.data && templates.data) {
    return <CvWorkspace cv={cvQuery.data} supplements={supplements.data} catalog={templates.data} />;
  }

  const failed = [cvQuery, supplements, templates].find((query) => query.isError);

  return (
    <main className="jp-page">
      <ApplyReturnBar />
      <PageHead title={t("cvBuilder.title")} lead={t("cvBuilder.lead")} />
      {failed ? (
        <Alert
          tone="error"
          action={
            <Button
              variant="secondary"
              onClick={() => {
                void cvQuery.refetch();
                void supplements.refetch();
                void templates.refetch();
              }}
            >
              {t("cvBuilder.retry")}
            </Button>
          }
        >
          {loadErrorMessage(failed.error, t("cvBuilder.loadWhat"))}
        </Alert>
      ) : (
        <SkeletonBlock height={420} label={t("cvBuilder.loading")} />
      )}
    </main>
  );
}

type Tab = "content" | "layout";

function CvWorkspace({
  cv,
  supplements,
  catalog,
}: {
  cv: CvData;
  supplements: CvSupplement[];
  catalog: CvTemplateCatalog;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("content");
  const [layout, setLayout] = useState<CvLayout>(() => savedLayout(cv));
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<Preview>({ status: "idle" });

  const dirty = JSON.stringify(layout) !== JSON.stringify(savedLayout(cv));
  const hasContent = cv.sections.length > 0;
  const stamp = stampOf(cv);
  const stale = preview.status === "ready" && preview.stamp !== stamp;

  const reload = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.cv }),
      queryClient.invalidateQueries({ queryKey: queryKeys.cvSupplements }),
    ]);
  }, [queryClient]);

  const render = useCallback(
    async (of: string) => {
      setPreview({ status: "loading" });
      try {
        const { blob } = await exportCv("pdf");
        setPreview({ status: "ready", data: await blob.arrayBuffer(), stamp: of });
      } catch (e) {
        const status = httpStatus(e);
        setPreview({
          status: "error",
          message:
            status === 503
              ? t("cvBuilder.previewUnavailable")
              : status === 422
                ? t("cvBuilder.previewFailed")
                : apiErrorMessage(e, t("cvBuilder.previewFailed")),
        });
      }
    },
    [t],
  );

  // The preview renders itself when the page opens; later changes are flagged and re-rendered on request.
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    if (hasContent) void render(stamp);
  }, [hasContent, render, stamp]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const freshCv = () => queryClient.fetchQuery({ queryKey: queryKeys.cv, queryFn: fetchCv, staleTime: 0 });

  /** False when the changes are still unsaved. */
  async function save(): Promise<boolean> {
    if (!dirty) return true;
    if (saving) return false;
    setSaving(true);
    try {
      await updateCvConfig({
        templateCode: layout.templateCode,
        locale: layout.locale,
        sectionOrder: layout.order,
        styleJson: JSON.stringify(layout.style),
        version: cv.documentVersion > 0 ? cv.documentVersion : undefined,
      });
      const next = await freshCv();
      setLayout(savedLayout(next));
      showToast({ kind: "success", title: t("cvBuilder.saved") });
      if (next.sections.length > 0) void render(stampOf(next));
      return true;
    } catch (e) {
      if (httpStatus(e) === 409) {
        // Someone else saved first: show their version instead of overwriting it.
        setLayout(savedLayout(await freshCv()));
        showToast({ kind: "error", title: t("cvBuilder.conflict") });
      } else {
        showToast({ kind: "error", title: apiErrorMessage(e, t("cvBuilder.saveFailed")) });
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function download(format: CvExportFormat) {
    try {
      const { blob, filename } = await exportCv(format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      showToast({
        kind: "error",
        title:
          httpStatus(e) === 503 ? t("cvBuilder.previewUnavailable") : apiErrorMessage(e, t("cvBuilder.exportFailed")),
      });
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    }
  }

  function tabKey(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const next: Tab = tab === "content" ? "layout" : "content";
    setTab(next);
    document.getElementById(`cv-tab-${next}`)?.focus();
  }

  return (
    <main className="jp-page jp-cvpage" onKeyDown={onKeyDown}>
      <ApplyReturnBar beforeReturn={save} />
      <PageHead
        title={t("cvBuilder.title")}
        lead={t("cvBuilder.lead")}
        actions={
          <>
            <span className="jp-cv-export-label">{t("cvBuilder.exportLabel")}</span>
            <Button icon="download" disabled={!hasContent} onClick={() => void download("pdf")}>
              {t("cvBuilder.exportPdf")}
            </Button>
            <Button variant="secondary" disabled={!hasContent} onClick={() => void download("json")}>
              {t("cvBuilder.exportJson")}
            </Button>
            <Button variant="secondary" disabled={!hasContent} onClick={() => void download("markdown")}>
              {t("cvBuilder.exportMarkdown")}
            </Button>
          </>
        }
      />

      {!cv.personal.fullName.trim() && (
        <Alert tone="warning">
          {t("cvBuilder.noName")} <Link to="/profile">{t("cvBuilder.editProfile")}</Link>
        </Alert>
      )}

      <div className="jp-cv-layout">
        <div className="jp-cv-editor">
          <div className="jp-tabs" role="tablist" aria-label={t("cvBuilder.title")}>
            {(["content", "layout"] as const).map((key) => (
              <button
                key={key}
                id={`cv-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={tab === key}
                aria-controls="cv-tabpanel"
                tabIndex={tab === key ? 0 : -1}
                className={cx("jp-tab", tab === key && "is-active")}
                onClick={() => setTab(key)}
                onKeyDown={tabKey}
              >
                {key === "content" ? t("cvBuilder.tabContent") : t("cvBuilder.tabLayout")}
                {key === "layout" && dirty && <span className="jp-tab-dot" aria-hidden="true" />}
              </button>
            ))}
          </div>

          <div id="cv-tabpanel" role="tabpanel" aria-labelledby={`cv-tab-${tab}`} className="jp-cv-tabpanel">
            {tab === "content" ? (
              <CvContentTab cv={cv} supplements={supplements} catalog={catalog} onChange={reload} />
            ) : (
              <CvLayoutTab layout={layout} catalog={catalog} cv={cv} onChange={setLayout} />
            )}
          </div>

          {dirty && (
            <div className="jp-cv-savebar" role="status">
              <span>{t("cvBuilder.unsaved")}</span>
              <Button variant="secondary" disabled={saving} onClick={() => setLayout(savedLayout(cv))}>
                {t("cvBuilder.discard")}
              </Button>
              <Button loading={saving} onClick={() => void save()}>
                {t("cvBuilder.saveLayout")}
              </Button>
            </div>
          )}
        </div>

        <section className="jp-cv-preview" aria-label={t("cvBuilder.preview")}>
          <div className="jp-cv-preview-bar">
            <h2 className="jp-h3">{t("cvBuilder.preview")}</h2>
            <span className={cx("jp-cv-preview-note", (dirty || stale) && "is-warning")} role="status">
              {dirty ? t("cvBuilder.previewUnsaved") : stale ? t("cvBuilder.previewStale") : ""}
            </span>
            <Button
              variant="secondary"
              disabled={!hasContent}
              loading={preview.status === "loading"}
              onClick={() => void render(stamp)}
            >
              {t("cvBuilder.refreshPreview")}
            </Button>
          </div>
          <div className={cx("jp-cv-paper", stale && "is-stale")}>
            {!hasContent && <EmptyState title={t("cvBuilder.emptyTitle")}>{t("cvBuilder.emptyText")}</EmptyState>}
            {hasContent && preview.status === "idle" && (
              <EmptyState title={t("cvBuilder.previewIdle")}>{t("cvBuilder.previewIdleText")}</EmptyState>
            )}
            {preview.status === "loading" && <SkeletonBlock height={520} label={t("cvBuilder.previewLoading")} />}
            {preview.status === "error" && <Alert tone="error">{preview.message}</Alert>}
            {hasContent && preview.status === "ready" && <PdfViewer data={preview.data} />}
          </div>
        </section>
      </div>
    </main>
  );
}
