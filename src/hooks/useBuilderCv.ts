import { useQuery } from "@tanstack/react-query";
import { exportCv, fetchCv } from "../lib/cvApi";
import { queryKeys } from "../lib/queryClient";
import type { CvData } from "../types/cv";

/** A CV with no entries in any section renders as a near-empty page: nothing worth sending. */
const hasEntries = (cv: CvData) => cv.sections.some((section) => section.items.length > 0);

/**
 * The CV of the builder as a candidate would send it: its content, and (once `render` is true) the PDF.
 * The PDF is keyed by everything it depends on, so the file previewed is the file attached.
 */
export function useBuilderCv(userId: string | undefined, render: boolean) {
  const cv = useQuery({
    queryKey: queryKeys.cv,
    queryFn: fetchCv,
    enabled: !!userId,
    staleTime: 0,
    // Uploading a file must not wait on this.
    retry: false,
  });
  const data = cv.data;
  const filled = !!data && hasEntries(data);
  const stamp = data
    ? JSON.stringify([data.locale, data.template, data.sectionOrder, data.personal, data.sections])
    : "";
  const pdf = useQuery({
    queryKey: ["cv-pdf", userId, stamp],
    queryFn: async () => {
      const { blob, filename } = await exportCv("pdf");
      return new File([blob], filename, { type: "application/pdf" });
    },
    enabled: render && filled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return { cv, filled, pdf };
}

export type BuilderCv = ReturnType<typeof useBuilderCv>;
