import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PdfViewer } from "./PdfViewer";
import { Alert, Button, ButtonLink, Icon, Modal, SkeletonBlock } from "./ui";
import type { BuilderCv } from "../hooks/useBuilderCv";
import { CV_MAX_BYTES } from "../lib/applicationsApi";
import { httpStatus, loadErrorMessage } from "../lib/http";

/** The builder's CV inside the apply step: ready to send, being rendered, empty, or failed. */
export function ApplyBuilderCv({
  builder,
  onPreview,
  onLeave,
}: {
  builder: BuilderCv;
  onPreview: () => void;
  /** Keep the application before going to the CV builder. */
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const { cv, filled, pdf } = builder;

  if (cv.isPending) return <SkeletonBlock height={96} label={t("apply.cv.loading")} />;
  if (cv.isError) {
    return (
      <Alert
        tone="warning"
        action={
          <Button variant="secondary" loading={cv.isFetching} onClick={() => void cv.refetch()}>
            {t("jobs.retry")}
          </Button>
        }
      >
        {loadErrorMessage(cv.error, t("apply.cv.loadWhat"))}
      </Alert>
    );
  }

  const edit = (
    <ButtonLink variant={filled ? "ghost" : "secondary"} to="/cv" onClick={onLeave}>
      {t(filled ? "apply.cv.edit" : "apply.cv.create")}
    </ButtonLink>
  );

  if (!filled) {
    return (
      <div className="jp-apply-builder">
        <Icon name="file" size={24} />
        <p className="jp-apply-builder-text">
          <strong>{t("apply.cv.empty")}</strong>
        </p>
        <div className="jp-apply-builder-actions">{edit}</div>
      </div>
    );
  }

  const tooLarge = (pdf.data?.size ?? 0) > CV_MAX_BYTES;
  const status = pdf.isError ? httpStatus(pdf.error) : undefined;
  const failure = tooLarge
    ? t("apply.cv.tooLarge")
    : pdf.isError
      ? t(status === 503 ? "apply.cv.unavailable" : "apply.cv.renderFailed")
      : null;

  if (failure) {
    return (
      <Alert
        tone="error"
        action={
          <>
            {!tooLarge && (
              <Button variant="secondary" loading={pdf.isFetching} onClick={() => void pdf.refetch()}>
                {t("jobs.retry")}
              </Button>
            )}
            {edit}
          </>
        }
      >
        {failure}
      </Alert>
    );
  }

  const sections = cv.data.sections.filter((section) => section.items.length > 0);
  return (
    <div className="jp-apply-builder is-ready">
      <Icon name="file" size={24} />
      <p className="jp-apply-builder-text" role="status">
        <strong>{pdf.data ? pdf.data.name : t("apply.cv.preparing")}</strong>
        <span>{sections.map((section) => section.title).join(" · ")}</span>
      </p>
      <div className="jp-apply-builder-actions">
        <Button variant="secondary" icon="eye" disabled={!pdf.data} onClick={onPreview}>
          {t("apply.cv.preview")}
        </Button>
        {edit}
      </div>
    </div>
  );
}

/** The exact PDF that will be attached. */
export function CvPreviewDialog({ file, open, onClose }: { file: File | null; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [data, setData] = useState<ArrayBuffer | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    if (open && file) {
      void file.arrayBuffer().then((buffer) => {
        if (alive) setData(buffer);
      });
    }
    return () => {
      alive = false;
    };
  }, [open, file]);

  return (
    <Modal open={open} size="lg" title={t("apply.cv.previewTitle")} onClose={onClose}>
      {open && (data ? <PdfViewer data={data} /> : <SkeletonBlock height={420} label={t("apply.cv.preparing")} />)}
    </Modal>
  );
}
