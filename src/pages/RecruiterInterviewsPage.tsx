import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { InterviewCalendar } from "../components/InterviewCalendar";
import { RescheduleInterviewDialog } from "../components/RescheduleInterviewDialog";
import { Alert, Button, Modal, SkeletonBlock } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { cancelInterview, listInterviews, rescheduleInterview, type Interview } from "../lib/engagementApi";
import { apiErrorMessage, loadErrorMessage } from "../lib/http";
import { showToast } from "../lib/toastBus";

/** Every interview this recruiter scheduled, on a month grid with its reschedule, resend and cancel actions. */
export default function RecruiterInterviewsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("recruiter.documentTitles.interviews"));
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState<Interview | null>(null);
  const [rescheduling, setRescheduling] = useState<Interview | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["recruiter", "interviews"] });

  const interviews = useQuery({
    queryKey: ["recruiter", "interviews"],
    queryFn: () => listInterviews(),
    staleTime: 30_000,
  });

  const cancel = useMutation({
    mutationFn: (id: string) => cancelInterview(id, true),
    onSuccess: (result) => {
      showToast({
        title: result.inviteSent
          ? t("recruiter.interview.cancelledAndMailed")
          : t("recruiter.interview.cancelledNoMail"),
        kind: result.inviteSent ? "success" : "warning",
      });
      setCancelling(null);
      refresh();
    },
    onError: (error: unknown) =>
      showToast({ title: apiErrorMessage(error, t("recruiter.interview.cancelFailed")), kind: "error" }),
  });

  // Same time, sendUpdate: app-svc mails the invite again without making it a new version of the event.
  const resend = useMutation({
    mutationFn: (interview: Interview) =>
      rescheduleInterview(interview.id, {
        startsAtUtc: interview.startsAtUtc,
        durationMinutes: interview.durationMinutes,
        sendUpdate: true,
      }),
    onSuccess: (result) => {
      showToast({
        title: result.inviteSent ? t("recruiter.interview.resent") : t("recruiter.interview.resendFailed"),
        kind: result.inviteSent ? "success" : "warning",
      });
      refresh();
    },
    onError: (error: unknown) =>
      showToast({ title: apiErrorMessage(error, t("recruiter.interview.resendFailed")), kind: "error" }),
  });

  return (
    <RecruiterShell title={t("recruiter.interviews.title")} lead={t("recruiter.interviews.lead")}>
      {interviews.isPending && <SkeletonBlock height={380} label={t("interviews.loading")} />}
      {interviews.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={interviews.isFetching} onClick={() => void interviews.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(interviews.error, t("interviews.loadWhat"))}
        </Alert>
      )}
      {interviews.data && (
        <InterviewCalendar
          interviews={interviews.data}
          viewer="recruiter"
          onCancel={setCancelling}
          cancellingId={cancel.isPending ? (cancel.variables ?? null) : null}
          onReschedule={setRescheduling}
          onResend={(interview) => resend.mutate(interview)}
          resendingId={resend.isPending ? (resend.variables?.id ?? null) : null}
        />
      )}

      <RescheduleInterviewDialog
        interview={rescheduling}
        onClose={() => setRescheduling(null)}
        onSaved={(result) => {
          showToast({
            title: result.inviteSent
              ? t("recruiter.interview.rescheduledAndMailed")
              : t("recruiter.interview.rescheduledNoMail"),
            kind: result.inviteSent ? "success" : "warning",
          });
          refresh();
        }}
      />

      <Modal
        open={Boolean(cancelling)}
        title={t("recruiter.interview.cancelTitle")}
        onClose={() => setCancelling(null)}
        footer={
          <>
            <Button variant="secondary" type="button" onClick={() => setCancelling(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              loading={cancel.isPending}
              onClick={() => cancelling && cancel.mutate(cancelling.id)}
            >
              {t("recruiter.interview.cancelConfirm")}
            </Button>
          </>
        }
      >
        <p>
          {t("recruiter.interview.cancelBody", {
            job: cancelling?.jobTitle ?? "",
            name: cancelling?.applicantName ?? cancelling?.applicantEmail ?? "",
          })}
        </p>
      </Modal>
    </RecruiterShell>
  );
}
