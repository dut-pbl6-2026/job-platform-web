import { api } from "./api";
import type {
  CvConfigResult,
  CvConfigUpdate,
  CvData,
  CvSupplement,
  CvSupplementInput,
  CvTemplateCatalog,
} from "../types/cv";

export async function fetchCv(): Promise<CvData> {
  const { data } = await api.get("/cv");
  return data as CvData;
}

export async function fetchCvTemplates(): Promise<CvTemplateCatalog> {
  const { data } = await api.get("/cv/templates");
  return data as CvTemplateCatalog;
}

export async function updateCvConfig(payload: CvConfigUpdate): Promise<CvConfigResult> {
  const { data } = await api.put("/cv", payload);
  return data as CvConfigResult;
}

export async function createCvSupplement(payload: CvSupplementInput): Promise<{ id: string }> {
  const { data } = await api.post("/cv/supplements", payload);
  return data as { id: string };
}

export async function fetchCvSupplements(): Promise<CvSupplement[]> {
  const { data } = await api.get("/cv/supplements");
  return data as CvSupplement[];
}

export async function updateCvSupplement(id: string, payload: CvSupplementInput): Promise<void> {
  await api.put(`/cv/supplements/${id}`, payload);
}

export async function deleteCvSupplement(id: string): Promise<void> {
  await api.delete(`/cv/supplements/${id}`);
}

export async function promoteCvSupplement(
  id: string,
): Promise<{ id: string; sectionType: string; promotedEntityId: string }> {
  const { data } = await api.post(`/cv/supplements/${id}/promote`);
  return data as { id: string; sectionType: string; promotedEntityId: string };
}

export type CvExportFormat = "pdf" | "json" | "markdown";

export async function exportCv(format: CvExportFormat): Promise<{ blob: Blob; filename: string }> {
  const response = await api.get("/cv/export", { params: { format }, responseType: "blob" });
  const disposition = String(response.headers["content-disposition"] ?? "");
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const extension = format === "markdown" ? "md" : format;
  return {
    blob: response.data as Blob,
    filename: match?.[1] ? decodeURIComponent(match[1]) : `cv.${extension}`,
  };
}
