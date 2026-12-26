// Backend (Job.Core) uses PascalCase without hyphen: "FullTime" | "PartTime" | "Contract" | "Internship"
// Frontend display uses hyphenated: "Full-time" | "Part-time"
// Keep union to support both raw API and normalized display values.
export type BackendEmploymentType = "FullTime" | "PartTime" | "Contract" | "Internship";
export type DisplayEmploymentType = "Full-time" | "Part-time" | "Contract" | "Internship";
export type EmploymentType = BackendEmploymentType | DisplayEmploymentType;

// Backend uses "Entry" | "Mid" | "Senior" | "Lead"; frontend historically used "Junior" | "Middle"
export type BackendExperienceLevel = "Entry" | "Mid" | "Senior" | "Lead";
export type DisplayExperienceLevel = "Junior" | "Middle" | "Senior" | "Lead";
export type ExperienceLevel = BackendExperienceLevel | DisplayExperienceLevel;

/** job-svc JobStatus, lower-cased by normalizeJob (api-conventions §6). */
export type JobStatus = "active" | "pending" | "closed" | "deleted" | "rejected";

// Normalization maps: backend -> display (used for UI tags / filters)
export const EMPLOYMENT_TYPE_DISPLAY: Record<string, DisplayEmploymentType> = {
  FullTime: "Full-time",
  "Full-time": "Full-time",
  PartTime: "Part-time",
  "Part-time": "Part-time",
  Contract: "Contract",
  Internship: "Internship",
};

export const EXPERIENCE_LEVEL_DISPLAY: Record<string, DisplayExperienceLevel> = {
  Entry: "Junior",
  Junior: "Junior",
  Mid: "Middle",
  Middle: "Middle",
  Senior: "Senior",
  Lead: "Lead",
};

export function normalizeEmploymentType(raw: string): DisplayEmploymentType {
  return EMPLOYMENT_TYPE_DISPLAY[raw] ?? (raw as DisplayEmploymentType);
}

export function normalizeExperienceLevel(raw: string): DisplayExperienceLevel {
  return EXPERIENCE_LEVEL_DISPLAY[raw] ?? (raw as DisplayExperienceLevel);
}

// Reverse maps: display value (normalizeJob output) -> the enum name job-svc accepts on write.
export const EMPLOYMENT_TYPE_BACKEND: Record<string, BackendEmploymentType> = {
  FullTime: "FullTime",
  "Full-time": "FullTime",
  PartTime: "PartTime",
  "Part-time": "PartTime",
  Contract: "Contract",
  Internship: "Internship",
};

export const EXPERIENCE_LEVEL_BACKEND: Record<string, BackendExperienceLevel> = {
  Entry: "Entry",
  Junior: "Entry",
  Mid: "Mid",
  Middle: "Mid",
  Senior: "Senior",
  Lead: "Lead",
};

export function toBackendEmploymentType(raw: string | undefined): BackendEmploymentType {
  return (raw && EMPLOYMENT_TYPE_BACKEND[raw]) || "FullTime";
}

export function toBackendExperienceLevel(raw: string | undefined): BackendExperienceLevel {
  return (raw && EXPERIENCE_LEVEL_BACKEND[raw]) || "Entry";
}

export interface Company {
  id: string;
  name: string;
  logoUrl?: string;
  website?: string;
  address?: string;
  industry?: string;
  verified?: boolean;
}

export interface Category {
  id: string;
  name: string;
}

export interface Job {
  id: string;
  title: string;
  description: string;
  company: Company;
  companyId: string;
  location: string;
  salaryMin: number;
  salaryMax: number;
  salaryCurrency: string;
  category: Category;
  categoryId: string;
  requirements: string | null;
  benefits: string | null;
  employmentType: EmploymentType;
  experienceLevel: ExperienceLevel;
  status: JobStatus;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  recruiterId?: string;
  skills?: string[];
  /** Set on the recruiter list: the company's jobs, who posted them and whether I may edit. */
  postedByMe?: boolean;
  canManage?: boolean;
}

export type FacetBucket = { value: string; count: number };

export type SearchFacets = {
  location?: FacetBucket[];
  employmentType?: FacetBucket[];
  experienceLevel?: FacetBucket[];
  category?: FacetBucket[];
  skills?: FacetBucket[];
};

export interface PaginatedJobs {
  items: Job[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
  facets?: SearchFacets;
}

export interface JobSearchParams {
  q?: string;
  location?: string;
  category?: string;
  page?: number; // 0-based
  size?: number;
  employmentType?: string;
  experienceLevel?: string;
  minSalary?: number;
  maxSalary?: number;
  sortBy?: string; // relevance | created_at_desc | salary_desc | salary_asc
  skills?: string;
  skillOp?: "and" | "or";
  salaryCurrency?: string;
}
