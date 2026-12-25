export interface Assignment {
  userId: string;
  assignedBy: string;
  assignedAt: string;
}

export interface HiringTeamMember {
  userId: string;
  role: string;
  addedBy: string;
}

export interface HiringTeam {
  id: string;
  jobId: string;
  companyId: string;
  name: string;
  createdBy: string;
  members: HiringTeamMember[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  isDone: boolean;
  doneBy: string | null;
  doneAt: string | null;
  sortOrder: number;
}

export interface RecruiterTask {
  id: string;
  jobId: string;
  applicationId: string | null;
  templateId: string | null;
  title: string;
  description: string | null;
  createdBy: string;
  assigneeId: string | null;
  dueAtUtc: string | null;
  priority: string;
  status: string;
  visibility: string;
  completedAt: string | null;
  isOverdue: boolean;
  checklist: ChecklistItem[];
}

export interface TaskPage {
  items: RecruiterTask[];
  page: number;
  size: number;
  total: number;
}

export interface Note {
  id: string;
  applicationId: string;
  authorId: string;
  authorName: string | null;
  parentNoteId: string | null;
  body: string;
  visibility: string;
  mentionedUserIds: string[];
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
}

export interface NotePage {
  items: Note[];
  page: number;
  size: number;
  total: number;
}

export interface PipelineStage {
  id: string;
  jobId: string;
  name: string;
  sortOrder: number;
  kind: string;
}

export interface DirectoryUser {
  userId: string;
  fullName: string;
  email: string;
}

export interface ChecklistTemplateItem {
  id?: string;
  label: string;
  createsTask: boolean;
  dueOffsetDays: number | null;
  sortOrder?: number;
}

export interface ChecklistTemplate {
  id: string;
  jobId: string;
  stageId: string | null;
  name: string;
  createdBy: string;
  items: ChecklistTemplateItem[];
}

export interface Activity {
  id: string;
  jobId: string;
  applicationId: string | null;
  type: string;
  actorId: string;
  actorName: string | null;
  subjectId: string | null;
  subjectUserId: string | null;
  label: string | null;
  from: string | null;
  to: string | null;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
}

export type Recommendation = "StrongNo" | "No" | "Yes" | "StrongYes";

export interface Feedback {
  id: string;
  interviewId: string;
  authorId: string;
  authorName: string | null;
  competencies: { name: string; score: number }[];
  notes: string | null;
  recommendation: Recommendation;
  createdAt: string;
  updatedAt: string;
}
