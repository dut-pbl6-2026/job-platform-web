export interface Skill {
  id: string;
  name: string;
  proficiency: number;
  yearsOfExperience: number;
}

export interface WorkExperience {
  id: string;
  company: string;
  title: string;
  startDate: string;
  endDate?: string | null;
  isCurrent: boolean;
  description?: string | null;
}

export interface Education {
  id: string;
  institution: string;
  degree: string;
  field: string;
  startDate: string;
  endDate?: string | null;
  grade?: string | null;
  description?: string | null;
}

export interface Project {
  id: string;
  name: string;
  role?: string | null;
  description?: string | null;
  url?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent: boolean;
}

export interface Certification {
  id: string;
  name: string;
  issuer?: string | null;
  credentialId?: string | null;
  credentialUrl?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

export const LANGUAGE_LEVELS = ["Basic", "Intermediate", "Advanced", "Fluent", "Native"] as const;

export interface Language {
  id: string;
  name: string;
  level: string;
}

export interface Award {
  id: string;
  title: string;
  issuer?: string | null;
  awardedOn?: string | null;
  description?: string | null;
}

export interface Volunteer {
  id: string;
  organization: string;
  role?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent: boolean;
  description?: string | null;
}

export interface Publication {
  id: string;
  title: string;
  venue?: string | null;
  publishedOn?: string | null;
  url?: string | null;
  doi?: string | null;
  description?: string | null;
}

export interface ProfileLink {
  id: string;
  label: string;
  url: string;
}

export interface CustomEntry {
  id: string;
  title: string;
  subtitle?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  description?: string | null;
}

export interface CustomSection {
  id: string;
  title: string;
  entries: CustomEntry[];
}

export interface Profile {
  id: string;
  userId: string;
  fullName: string;
  phone?: string | null;
  address?: string | null;
  headline?: string | null;
  summary?: string | null;
  avatarUrl?: string | null;
  dateOfBirth?: string | null;
  skills: Skill[];
  experiences: WorkExperience[];
  education: Education[];
  projects: Project[];
  certifications: Certification[];
  languages: Language[];
  awards: Award[];
  volunteer: Volunteer[];
  publications: Publication[];
  links: ProfileLink[];
  customSections: CustomSection[];
  createdAt: string;
  updatedAt: string;
}

export interface ProfileUpdate {
  fullName: string;
  phone?: string;
  address?: string;
  headline?: string;
  summary?: string;
  avatarUrl?: string;
  dateOfBirth?: string;
}
