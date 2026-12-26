/**
 * What the candidate has put into an application, kept while they step out to edit their CV or profile.
 * Memory only: a File cannot be stored, and a half-written application should not outlive the tab.
 */
export interface ApplyDraft {
  userId: string;
  jobId: string;
  jobTitle: string;
  cover: string;
  file: File | null;
  source: CvSource | null;
}

export type CvSource = "builder" | "upload";

let draft: ApplyDraft | null = null;

export function saveApplyDraft(next: ApplyDraft) {
  draft = next;
}

export function clearApplyDraft() {
  draft = null;
}

/** The unfinished application of this user, if there is one; with `jobId`, only if it is for that job. */
export function readApplyDraft(userId: string | undefined, jobId?: string): ApplyDraft | null {
  if (!draft || draft.userId !== userId) return null;
  return jobId === undefined || draft.jobId === jobId ? draft : null;
}
