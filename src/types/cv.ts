export interface CvTemplateInfo {
  code: string;
  name: string;
  version: number;
}

export interface CvTemplateCatalog {
  templates: CvTemplateInfo[];
  sections: string[];
}

export interface CvTemplate {
  code: string;
  name: string;
  version: number;
  styleJson: string;
}

export interface CvPersonal {
  fullName: string;
  headline?: string | null;
  summary?: string | null;
  phone?: string | null;
  address?: string | null;
  dateOfBirth?: string | null;
  avatarUrl?: string | null;
}

export interface CvEntry {
  id: string;
  source: string;
  title: string;
  subtitle?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent: boolean;
  description?: string | null;
  url?: string | null;
  meta: Record<string, string | null>;
}

export interface CvSection {
  type: string;
  title: string;
  items: CvEntry[];
}

export interface CvData {
  schemaVersion: number;
  locale: string;
  generatedAt: string;
  template: CvTemplate;
  sectionOrder: string[];
  personal: CvPersonal;
  sections: CvSection[];
  documentVersion: number;
}

export interface CvConfigUpdate {
  templateCode?: string;
  styleJson?: string;
  sectionOrder?: string[];
  locale?: string;
  version?: number;
}

export interface CvConfigResult {
  version: number;
  templateCode: string;
  templateVersion: number;
  locale: string;
  sectionOrder: string[];
}

export interface CvSupplementInput {
  sectionType: string;
  title: string;
  subtitle?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean;
  description?: string | null;
  url?: string | null;
  payloadJson?: string | null;
}

/** GET /api/cv/supplements: an entry that exists only on the CV until it is promoted to the profile. */
export interface CvSupplement extends CvSupplementInput {
  id: string;
  isPromoted: boolean;
  promotedEntityId?: string | null;
}

export interface CvStyle {
  accent: string;
  fontSizePt: number;
  marginCm: number;
}
