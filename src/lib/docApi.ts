import { api } from "./api";

export type DocSpace = {
  id: string;
  name: string;
  description: string | null;
  pageCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DocSpaceInput = { name: string; description?: string | null };

export type DocPageSummary = {
  id: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  updatedByName: string | null;
};

export type DocPage = DocPageSummary & {
  bodyHtml: string;
  createdByName: string | null;
};

export type DocComment = {
  id: string;
  pageId: string;
  parentId: string | null;
  authorId: string;
  authorName: string | null;
  body: string;
  anchorText: string | null;
  anchorStart: number | null;
  anchorEnd: number | null;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DocCommentInput = {
  body: string;
  parentId?: string | null;
  anchorText?: string | null;
  anchorStart?: number | null;
  anchorEnd?: number | null;
};

export async function fetchDocSpaces(): Promise<DocSpace[]> {
  const { data } = await api.get("/docs/spaces");
  return data as DocSpace[];
}

export async function createDocSpace(input: DocSpaceInput): Promise<DocSpace> {
  const { data } = await api.post("/docs/spaces", input);
  return data as DocSpace;
}

export async function updateDocSpace(id: string, input: DocSpaceInput): Promise<DocSpace> {
  const { data } = await api.put(`/docs/spaces/${encodeURIComponent(id)}`, input);
  return data as DocSpace;
}

export async function deleteDocSpace(id: string): Promise<void> {
  await api.delete(`/docs/spaces/${encodeURIComponent(id)}`);
}

export async function fetchDocPages(spaceId: string): Promise<DocPageSummary[]> {
  const { data } = await api.get(`/docs/spaces/${encodeURIComponent(spaceId)}/pages`);
  return data as DocPageSummary[];
}

export async function createDocPage(
  spaceId: string,
  input: { title: string; parentId?: string | null; bodyHtml?: string },
): Promise<DocPage> {
  const { data } = await api.post(`/docs/spaces/${encodeURIComponent(spaceId)}/pages`, input);
  return data as DocPage;
}

export async function fetchDocPage(pageId: string): Promise<DocPage> {
  const { data } = await api.get(`/docs/pages/${encodeURIComponent(pageId)}`);
  return data as DocPage;
}

export async function updateDocPage(pageId: string, input: { title: string; bodyHtml: string }): Promise<DocPage> {
  const { data } = await api.put(`/docs/pages/${encodeURIComponent(pageId)}`, input);
  return data as DocPage;
}

export async function deleteDocPage(pageId: string): Promise<void> {
  await api.delete(`/docs/pages/${encodeURIComponent(pageId)}`);
}

export async function moveDocPage(
  pageId: string,
  input: { spaceId?: string | null; parentId?: string | null; position: number },
): Promise<DocPage> {
  const { data } = await api.post(`/docs/pages/${encodeURIComponent(pageId)}/move`, {
    spaceId: input.spaceId ?? null,
    parentId: input.parentId ?? null,
    position: input.position,
  });
  return data as DocPage;
}

export async function fetchDocComments(pageId: string): Promise<DocComment[]> {
  const { data } = await api.get(`/docs/pages/${encodeURIComponent(pageId)}/comments`);
  return data as DocComment[];
}

export async function createDocComment(pageId: string, input: DocCommentInput): Promise<DocComment> {
  const { data } = await api.post(`/docs/pages/${encodeURIComponent(pageId)}/comments`, input);
  return data as DocComment;
}

export async function updateDocComment(commentId: string, body: string): Promise<DocComment> {
  const { data } = await api.put(`/docs/comments/${encodeURIComponent(commentId)}`, { body });
  return data as DocComment;
}

export async function deleteDocComment(commentId: string): Promise<void> {
  await api.delete(`/docs/comments/${encodeURIComponent(commentId)}`);
}
