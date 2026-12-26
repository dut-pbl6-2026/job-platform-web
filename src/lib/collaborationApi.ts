import { api } from "./api";
import type {
  Activity,
  Assignment,
  ChecklistTemplate,
  ChecklistTemplateItem,
  DirectoryUser,
  Feedback,
  HiringTeam,
  Note,
  NotePage,
  Paged,
  PipelineStage,
} from "../types/collaboration";

/** The people of the caller's company, used to turn user ids into names and to pick colleagues. */
export async function fetchDirectory(): Promise<DirectoryUser[]> {
  const { data } = await api.get("/hiring-teams/directory");
  return (data as { items: DirectoryUser[] }).items;
}

export async function fetchApplicationNotes(applicationId: string, page = 0, size = 100): Promise<NotePage> {
  const { data } = await api.get(`/applications/${applicationId}/notes`, { params: { page, size } });
  return data as NotePage;
}

export async function createApplicationNote(
  applicationId: string,
  payload: { body: string; visibility: string; parentNoteId?: string | null },
): Promise<Note> {
  const { data } = await api.post(`/applications/${applicationId}/notes`, payload);
  return data as Note;
}

export async function updateApplicationNote(applicationId: string, noteId: string, body: string): Promise<void> {
  await api.put(`/applications/${applicationId}/notes/${noteId}`, { body });
}

export async function deleteApplicationNote(applicationId: string, noteId: string): Promise<void> {
  await api.delete(`/applications/${applicationId}/notes/${noteId}`);
}

export async function fetchAssignments(applicationId: string): Promise<Assignment[]> {
  const { data } = await api.get(`/applications/${applicationId}/assignments`);
  return data as Assignment[];
}

export async function assignRecruiter(applicationId: string, userId: string): Promise<void> {
  await api.post(`/applications/${applicationId}/assignments`, { userId });
}

export async function unassignRecruiter(applicationId: string, userId: string): Promise<void> {
  await api.delete(`/applications/${applicationId}/assignments/${userId}`);
}

export async function fetchHiringTeams(jobId: string): Promise<HiringTeam[]> {
  const { data } = await api.get(`/jobs/${jobId}/hiring-teams`);
  return data as HiringTeam[];
}

export async function createHiringTeam(jobId: string, name: string): Promise<void> {
  await api.post(`/jobs/${jobId}/hiring-teams`, { name });
}

export async function renameHiringTeam(teamId: string, name: string): Promise<void> {
  await api.put(`/hiring-teams/${teamId}`, { name });
}

export async function deleteHiringTeam(teamId: string): Promise<void> {
  await api.delete(`/hiring-teams/${teamId}`);
}

export async function addHiringTeamMember(teamId: string, userId: string, role: string): Promise<void> {
  await api.post(`/hiring-teams/${teamId}/members`, { userId, role });
}

export async function updateHiringTeamMember(teamId: string, userId: string, role: string): Promise<void> {
  await api.put(`/hiring-teams/${teamId}/members/${userId}`, { role });
}

export async function removeHiringTeamMember(teamId: string, userId: string): Promise<void> {
  await api.delete(`/hiring-teams/${teamId}/members/${userId}`);
}

export async function fetchPipelineStages(jobId: string): Promise<PipelineStage[]> {
  const { data } = await api.get(`/jobs/${jobId}/pipeline-stages`);
  return [...(data as PipelineStage[])].sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function createPipelineStage(jobId: string, payload: { name: string; kind: string }): Promise<void> {
  await api.post(`/jobs/${jobId}/pipeline-stages`, payload);
}

export async function updatePipelineStage(
  stageId: string,
  payload: { name?: string; kind?: string; sortOrder?: number },
): Promise<void> {
  await api.put(`/pipeline-stages/${stageId}`, payload);
}

export async function deletePipelineStage(stageId: string): Promise<void> {
  await api.delete(`/pipeline-stages/${stageId}`);
}

/** `expectedStageId` lets the service refuse (409) when someone else moved the applicant first. */
export async function moveApplicationStage(
  applicationId: string,
  stageId: string,
  expectedStageId: string | null,
): Promise<{ createdTaskIds: string[] }> {
  const { data } = await api.put(`/applications/${applicationId}/stage`, { stageId, expectedStageId });
  return data as { createdTaskIds: string[] };
}

export async function fetchActivity(
  scope: "jobs" | "applications",
  id: string,
  page = 0,
  size = 20,
): Promise<Paged<Activity>> {
  const { data } = await api.get(`/${scope}/${id}/activity`, { params: { page, size } });
  return data as Paged<Activity>;
}

export type ChecklistTemplateInput = {
  name: string;
  stageId?: string | null;
  items: ChecklistTemplateItem[];
};

export async function fetchChecklistTemplates(jobId: string): Promise<ChecklistTemplate[]> {
  const { data } = await api.get(`/jobs/${jobId}/checklist-templates`);
  return data as ChecklistTemplate[];
}

export async function createChecklistTemplate(jobId: string, input: ChecklistTemplateInput): Promise<void> {
  await api.post(`/jobs/${jobId}/checklist-templates`, input);
}

export async function updateChecklistTemplate(id: string, input: ChecklistTemplateInput): Promise<void> {
  await api.put(`/checklist-templates/${id}`, input);
}

export async function deleteChecklistTemplate(id: string): Promise<void> {
  await api.delete(`/checklist-templates/${id}`);
}

export async function applyChecklistTemplate(applicationId: string, templateId: string): Promise<void> {
  await api.post(`/applications/${applicationId}/checklists/apply`, { templateId });
}

export async function fetchFeedback(interviewId: string): Promise<Feedback[]> {
  const { data } = await api.get(`/interviews/${interviewId}/feedback`);
  if (Array.isArray(data)) return data as Feedback[];
  return ((data as { items?: Feedback[] } | null)?.items ?? (data ? [data as Feedback] : [])) as Feedback[];
}

export async function saveFeedback(
  interviewId: string,
  input: Pick<Feedback, "competencies" | "notes" | "recommendation">,
): Promise<void> {
  await api.put(`/interviews/${interviewId}/feedback`, input);
}
