import { api } from "./api";
import type { TaskPage } from "../types/collaboration";

export async function fetchApplicationTasks(applicationId: string, page = 0, size = 50): Promise<TaskPage> {
  const { data } = await api.get(`/applications/${applicationId}/tasks`, { params: { page, size } });
  return data as TaskPage;
}

export async function fetchMyTasks(params: {
  status?: string;
  overdue?: boolean;
  page?: number;
  size?: number;
}): Promise<TaskPage> {
  const { data } = await api.get("/tasks/mine", { params });
  return data as TaskPage;
}

export async function createApplicationTask(
  applicationId: string,
  payload: {
    title: string;
    description?: string | null;
    dueAtUtc?: string | null;
    priority?: string;
    visibility?: string;
    assigneeId?: string | null;
  },
): Promise<void> {
  await api.post(`/applications/${applicationId}/tasks`, payload);
}

/** Omitted fields are kept; a null description or due date clears it. */
export async function updateTask(
  taskId: string,
  payload: { title?: string; description?: string | null; dueAtUtc?: string | null; priority?: string },
): Promise<void> {
  await api.put(`/tasks/${taskId}`, payload);
}

export type TaskAction = "start" | "block" | "complete" | "cancel" | "reopen";

export async function changeTaskStatus(taskId: string, action: TaskAction): Promise<void> {
  await api.post(`/tasks/${taskId}/${action}`);
}

export async function assignTask(taskId: string, userId: string): Promise<void> {
  await api.post(`/tasks/${taskId}/assign`, { userId });
}

export async function deleteTask(taskId: string): Promise<void> {
  await api.delete(`/tasks/${taskId}`);
}

export async function addChecklistItem(taskId: string, label: string): Promise<void> {
  await api.post(`/tasks/${taskId}/checklist`, { label });
}

export async function toggleChecklistItem(itemId: string): Promise<void> {
  await api.put(`/checklist/${itemId}/toggle`);
}

export async function deleteChecklistItem(taskId: string, itemId: string): Promise<void> {
  await api.delete(`/tasks/${taskId}/checklist/${itemId}`);
}
