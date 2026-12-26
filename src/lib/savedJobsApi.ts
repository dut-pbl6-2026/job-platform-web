import { api } from "./api";
import { normalizeJob } from "./jobsApi";
import type { Job } from "../types/job";

export type SavedJob = { jobId: string; savedAt: string; status: string | null; job: Job };

export type SavedJobsPage = { items: SavedJob[]; total: number; page: number; totalPages: number };

/** job-svc pages saved jobs from 1. */
export async function fetchSavedJobs(page1: number, size: number): Promise<SavedJobsPage> {
  const { data } = await api.get("/saved-jobs", { params: { page: page1, size } });
  const raw = data as {
    items: { jobId: string; savedAt: string; status: string | null; job: Record<string, unknown> }[];
    total: number;
    page: number;
    totalPages: number;
  };
  return {
    ...raw,
    items: raw.items.map((item) => ({ ...item, job: normalizeJob(item.job) })),
  };
}

export async function saveJob(jobId: string): Promise<void> {
  await api.put(`/saved-jobs/${encodeURIComponent(jobId)}`);
}

export async function unsaveJob(jobId: string): Promise<void> {
  await api.delete(`/saved-jobs/${encodeURIComponent(jobId)}`);
}
