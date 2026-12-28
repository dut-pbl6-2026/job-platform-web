import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RecruiterShell } from "../components/RecruiterShell";
import { RichTextEditor, RichTextView } from "../components/RichTextEditor";
import {
  ActionMenu,
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Icon,
  Input,
  Modal,
  SkeletonBlock,
  cx,
} from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import {
  createDocComment,
  createDocPage,
  createDocSpace,
  deleteDocComment,
  deleteDocPage,
  deleteDocSpace,
  fetchDocComments,
  fetchDocPage,
  fetchDocPages,
  fetchDocSpaces,
  moveDocPage,
  updateDocComment,
  updateDocPage,
  updateDocSpace,
  type DocComment,
  type DocPage,
  type DocPageSummary,
  type DocSpace,
} from "../lib/docApi";
import { formatDateTime, formatDayTime } from "../lib/dates";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { usePeople } from "../lib/people";
import { isRichTextEmpty, sanitizeRichText } from "../lib/richText";
import { showToast } from "../lib/toastBus";

/* Tree helpers ---------------------------------------------------------------------------------- */

type OrgNode = { page: DocPageSummary; children: OrgNode[] };

const bySort = (a: DocPageSummary, b: DocPageSummary) =>
  a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, "vi");

function buildTree(pages: DocPageSummary[]): OrgNode[] {
  const ids = new Set(pages.map((page) => page.id));
  const childrenOf = new Map<string, DocPageSummary[]>();
  const roots: DocPageSummary[] = [];
  for (const page of pages) {
    const parent = page.parentId && ids.has(page.parentId) ? page.parentId : null;
    if (parent === null) {
      roots.push(page);
      continue;
    }
    const list = childrenOf.get(parent) ?? [];
    list.push(page);
    childrenOf.set(parent, list);
  }
  const build = (page: DocPageSummary, seen: Set<string>): OrgNode => {
    seen.add(page.id);
    const children = (childrenOf.get(page.id) ?? [])
      .filter((child) => !seen.has(child.id))
      .sort(bySort)
      .map((child) => build(child, seen));
    return { page, children };
  };
  return roots.sort(bySort).map((root) => build(root, new Set()));
}

/** Ids of every page below (and including) the given page. */
function subtreeIds(pages: DocPageSummary[], rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const page of pages) {
      if (page.parentId && result.has(page.parentId) && !result.has(page.id)) {
        result.add(page.id);
        grew = true;
      }
    }
  }
  return result;
}

function ancestorsOf(pages: DocPageSummary[], pageId: string): DocPageSummary[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const result: DocPageSummary[] = [];
  const seen = new Set<string>([pageId]);
  let current = byId.get(pageId)?.parentId ?? null;
  while (current && !seen.has(current)) {
    seen.add(current);
    const parent = byId.get(current);
    if (!parent) break;
    result.unshift(parent);
    current = parent.parentId;
  }
  return result;
}

/* Inline comment anchors ------------------------------------------------------------------------ */

type ResolvedAnchors = { html: string; resolved: Set<string>; unresolved: Set<string> };

function markRange(doc: Document, body: HTMLElement, start: number, end: number, commentId: string) {
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  let position = 0;
  for (const node of nodes) {
    const length = node.length;
    const nodeStart = position;
    position += length;
    const from = Math.max(start, nodeStart);
    const to = Math.min(end, position);
    if (to <= from || length === 0) continue;
    const target = from > nodeStart ? node.splitText(from - nodeStart) : node;
    const piece = to - from;
    if (piece < target.length) target.splitText(piece);
    const mark = doc.createElement("mark");
    mark.className = "jp-doc-anchor";
    mark.dataset.commentId = commentId;
    target.replaceWith(mark);
    mark.append(target);
  }
}

/** Wraps each inline comment's quoted passage in a highlight; falls back to a text search after edits. */
function resolveAnchors(bodyHtml: string, comments: DocComment[]): ResolvedAnchors {
  const safe = sanitizeRichText(bodyHtml);
  const doc = new DOMParser().parseFromString(`<body>${safe}</body>`, "text/html");
  const body = doc.body;
  const plain = body.textContent ?? "";
  const resolved = new Set<string>();
  const unresolved = new Set<string>();
  const inline = comments.filter(
    (comment) => !comment.parentId && comment.anchorText && comment.anchorStart != null && comment.anchorEnd != null,
  );
  const candidates: { commentId: string; start: number; end: number }[] = [];
  for (const comment of inline) {
    const quote = comment.anchorText ?? "";
    let start = comment.anchorStart ?? 0;
    let end = comment.anchorEnd ?? 0;
    const exact = start >= 0 && end <= plain.length && end > start && plain.slice(start, end).trim() === quote.trim();
    if (!exact) {
      start = plain.indexOf(quote);
      if (start < 0) {
        unresolved.add(comment.id);
        continue;
      }
      end = start + quote.length;
    }
    candidates.push({ commentId: comment.id, start, end });
  }
  candidates.sort((a, b) => a.start - b.start || a.end - b.end);
  const chosen: typeof candidates = [];
  let lastEnd = -1;
  for (const candidate of candidates) {
    if (candidate.start < lastEnd) {
      unresolved.add(candidate.commentId);
      continue;
    }
    chosen.push(candidate);
    lastEnd = candidate.end;
  }
  // Mark from the end so earlier offsets stay valid while text nodes split.
  chosen.sort((a, b) => b.start - a.start);
  for (const anchor of chosen) {
    markRange(doc, body, anchor.start, anchor.end, anchor.commentId);
    resolved.add(anchor.commentId);
  }
  return { html: body.innerHTML, resolved, unresolved };
}

type PendingAnchor = { text: string; start: number; end: number; top: number; left: number };

/* Spaces dialogs -------------------------------------------------------------------------------- */

type SpaceDialogState = { mode: "create" } | { mode: "edit"; space: DocSpace } | null;

function SpaceDialog({
  state,
  onClose,
  onSaved,
}: {
  state: SpaceDialogState;
  onClose: () => void;
  onSaved: (space: DocSpace, created: boolean) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!state) return;
    setName(state.mode === "edit" ? state.space.name : "");
    setDescription(state.mode === "edit" ? (state.space.description ?? "") : "");
    setError(null);
  }, [state]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!state) return;
    setError(null);
    if (!name.trim()) {
      setError(t("docs.spaceNameRequired"));
      return;
    }
    setBusy(true);
    try {
      const input = { name: name.trim(), description: description.trim() || null };
      const saved = state.mode === "edit" ? await updateDocSpace(state.space.id, input) : await createDocSpace(input);
      onSaved(saved, state.mode === "create");
    } catch (e) {
      setError(
        httpStatus(e) === 409
          ? t("docs.spaceNameTaken")
          : apiErrorMessage(e, state.mode === "create" ? t("docs.spaceCreateFailed") : t("docs.spaceSaveFailed")),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={state !== null}
      title={t(state?.mode === "edit" ? "docs.editSpace" : "docs.newSpace")}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="doc-space-form" loading={busy}>
            {t(state?.mode === "edit" ? "docs.saveSpace" : "docs.createSpace")}
          </Button>
        </>
      }
    >
      <form id="doc-space-form" className="jp-modal-form" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field id="doc-space-name" label={t("docs.spaceName")} required>
          <Input
            id="doc-space-name"
            value={name}
            maxLength={120}
            placeholder={t("docs.spaceNamePlaceholder")}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field id="doc-space-description" label={t("docs.spaceDescription")} optional>
          <Input
            id="doc-space-description"
            value={description}
            maxLength={500}
            placeholder={t("docs.spaceDescriptionPlaceholder")}
            autoComplete="off"
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

/* Page tree ------------------------------------------------------------------------------------- */

type DropPosition = "before" | "after" | "inside";
type DropTarget = { id: string; position: DropPosition };

function PageTree({
  pages,
  selectedId,
  collapsed,
  onToggle,
  onSelect,
  onMove,
  onAddChild,
  onDelete,
}: {
  pages: DocPageSummary[];
  selectedId: string | null;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onMove: (pageId: string, parentId: string | null, position: number) => void;
  onAddChild: (parent: DocPageSummary) => void;
  onDelete: (page: DocPageSummary) => void;
}) {
  const { t } = useTranslation();
  const tree = useMemo(() => buildTree(pages), [pages]);
  const byId = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  function siblingsOf(page: DocPageSummary) {
    return pages.filter((item) => (item.parentId ?? null) === (page.parentId ?? null)).sort(bySort);
  }

  function drop(dragId: string, target: DocPageSummary, position: DropPosition) {
    setDropTarget(null);
    setDragging(null);
    const drag = byId.get(dragId);
    if (!drag || drag.id === target.id) return;
    // A page cannot be moved under itself or any of its descendants.
    const blocked = subtreeIds(pages, drag.id);
    if (blocked.has(target.id)) return;

    if (position === "inside") {
      const children = pages.filter((item) => item.parentId === target.id && item.id !== drag.id).sort(bySort);
      onMove(drag.id, target.id, children.length);
      return;
    }
    const siblings = siblingsOf(target).filter((item) => item.id !== drag.id);
    const index = siblings.findIndex((item) => item.id === target.id);
    if (index < 0) return;
    onMove(drag.id, target.parentId ?? null, position === "before" ? index : index + 1);
  }

  function moveByStep(page: DocPageSummary, delta: -1 | 1) {
    const siblings = siblingsOf(page).filter((item) => item.id !== page.id);
    const sorted = siblingsOf(page);
    const current = sorted.findIndex((item) => item.id === page.id);
    const next = current + delta;
    if (next < 0 || next >= sorted.length) return;
    const neighbour = sorted[next];
    const without = siblings;
    let index = without.findIndex((item) => item.id === neighbour.id);
    if (index < 0) index = 0;
    if (delta === 1) index += 1;
    onMove(page.id, page.parentId ?? null, index);
  }

  const renderNodes = (nodes: OrgNode[], depth: number) => (
    <ul className={depth === 0 ? "jp-docs-tree-list" : "jp-docs-children"}>
      {nodes.map(({ page, children }) => {
        const open = !collapsed.has(page.id);
        const active = page.id === selectedId;
        const target = dropTarget?.id === page.id ? dropTarget : null;
        const siblings = siblingsOf(page);
        const index = siblings.findIndex((item) => item.id === page.id);
        return (
          <li
            key={page.id}
            className={cx(
              "jp-docs-node",
              target && `is-drop-${target.position}`,
              dragging === page.id && "is-dragging",
            )}
            draggable
            onDragStart={(event) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", page.id);
              setDragging(page.id);
            }}
            onDragEnd={() => {
              setDragging(null);
              setDropTarget(null);
            }}
            onDragOver={(event) => {
              if (!dragging || dragging === page.id) return;
              event.preventDefault();
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              const offset = event.clientY - rect.top;
              const ratio = offset / rect.height;
              const position: DropPosition = ratio < 0.28 ? "before" : ratio > 0.72 ? "after" : "inside";
              if (dropTarget?.id !== page.id || dropTarget.position !== position) {
                setDropTarget({ id: page.id, position });
              }
            }}
            onDrop={(event) => {
              if (!dragging) return;
              event.preventDefault();
              event.stopPropagation();
              drop(dragging, page, target?.position ?? "inside");
            }}
          >
            <div className={cx("jp-docs-row", active && "is-active")}>
              {children.length > 0 ? (
                <button
                  type="button"
                  className="jp-docs-toggle"
                  aria-label={t(open ? "docs.collapse" : "docs.expand", { title: page.title })}
                  aria-expanded={open}
                  onClick={() => onToggle(page.id)}
                >
                  <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
                </button>
              ) : (
                <span className="jp-docs-toggle" aria-hidden="true" />
              )}
              <button
                type="button"
                className="jp-docs-link"
                aria-current={active ? "page" : undefined}
                title={page.title}
                onClick={() => onSelect(page.id)}
              >
                <Icon name="file" size={14} />
                <span>{page.title}</span>
              </button>
              <ActionMenu
                label={t("docs.actionsOf", { title: page.title })}
                items={[
                  { label: t("docs.newChildPage"), icon: "plus", onSelect: () => onAddChild(page) },
                  {
                    label: t("docs.moveUp"),
                    icon: "sortUp",
                    disabled: index <= 0,
                    onSelect: () => moveByStep(page, -1),
                  },
                  {
                    label: t("docs.moveDown"),
                    icon: "sortDown",
                    disabled: index >= siblings.length - 1,
                    onSelect: () => moveByStep(page, 1),
                  },
                  { label: t("docs.deletePage"), icon: "trash", tone: "danger", onSelect: () => onDelete(page) },
                ]}
              />
            </div>
            {open && children.length > 0 && renderNodes(children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return <nav aria-label={t("docs.pages")}>{renderNodes(tree, 0)}</nav>;
}

/* Comments -------------------------------------------------------------------------------------- */

function CommentComposer({
  label,
  submitLabel,
  initial = "",
  autoFocus = false,
  onCancel,
  onSubmit,
}: {
  label: string;
  submitLabel: string;
  initial?: string;
  autoFocus?: boolean;
  onCancel?: () => void;
  onSubmit: (bodyHtml: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const { people, me } = usePeople();
  const [html, setHtml] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inputId = useId();

  const candidates = useMemo(
    () =>
      people
        .filter((person) => person.userId !== me)
        .map((person) => ({ id: person.userId, name: person.fullName || person.email, detail: person.email })),
    [people, me],
  );

  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus();
  }, [autoFocus]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (isRichTextEmpty(html)) {
      showToast({ kind: "error", title: t("docs.commentRequired") });
      return;
    }
    setBusy(true);
    const ok = await onSubmit(sanitizeRichText(html));
    setBusy(false);
    if (ok) setHtml("");
  }

  return (
    <form className="jp-composer" onSubmit={(event) => void submit(event)}>
      <div ref={ref}>
        <RichTextEditor
          id={inputId}
          label={label}
          value={html}
          onChange={(next) => setHtml(next)}
          placeholder={t("docs.commentPlaceholder")}
          minHeight={76}
          mentions={candidates}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void submit();
          }}
        />
      </div>
      <div className="jp-composer-foot">
        <span className="jp-muted jp-composer-hint">{t("collab.notes.hint")}</span>
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="submit" size="sm" loading={busy} disabled={isRichTextEmpty(html)}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function CommentCard({
  comment,
  pageId,
  isRoot,
  inline,
  unresolved,
  focused,
}: {
  comment: DocComment;
  pageId: string;
  isRoot: boolean;
  inline: boolean;
  unresolved: boolean;
  focused: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { nameOf, me } = usePeople();
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = comment.authorId === me;
  const author = comment.authorName || nameOf(comment.authorId);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["docs", "comments", pageId] });
  }

  async function saveEdit(bodyHtml: string) {
    setBusy(true);
    try {
      await updateDocComment(comment.id, bodyHtml);
      setEditing(false);
      showToast({ kind: "success", title: t("docs.commentSaved") });
      await refresh();
      return true;
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.commentFailed")) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveReply(bodyHtml: string) {
    setBusy(true);
    try {
      await createDocComment(pageId, { body: bodyHtml, parentId: comment.id });
      setReplying(false);
      showToast({ kind: "success", title: t("docs.commentAdded") });
      await refresh();
      return true;
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.commentFailed")) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteDocComment(comment.id);
      setDeleting(false);
      showToast({ kind: "success", title: t("docs.commentDeleted") });
      await refresh();
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.commentFailed")) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      id={`doc-comment-${comment.id}`}
      className={cx("jp-doc-comment", mine && "is-mine", focused && "is-focused")}
    >
      {inline && isRoot && comment.anchorText && (
        <blockquote className="jp-doc-quote">
          <span className="jp-sr-only">{t("docs.quoteLabel")}: </span>“{comment.anchorText}”
        </blockquote>
      )}
      <header className="jp-doc-comment-head">
        <strong>{mine ? t("collab.you") : author}</strong>
        <time dateTime={comment.createdAt}>{formatDayTime(comment.createdAt)}</time>
        {comment.editedAt && <span className="jp-muted">{t("collab.notes.edited")}</span>}
        {unresolved && (
          <span className="jp-tag is-amber" title={t("docs.anchorMissing")}>
            {t("docs.anchorMissing")}
          </span>
        )}
      </header>
      {editing ? (
        <CommentComposer
          label={t("docs.editingComment")}
          submitLabel={t("sections.save")}
          initial={comment.body}
          autoFocus
          onCancel={() => setEditing(false)}
          onSubmit={saveEdit}
        />
      ) : (
        <RichTextView html={comment.body} mentions className="jp-doc-comment-body" />
      )}
      {!editing && (
        <div className="jp-note-actions">
          {isRoot && (
            <button type="button" className="jp-textbtn" onClick={() => setReplying((value) => !value)}>
              {t("docs.commentReply")}
            </button>
          )}
          {mine && (
            <button type="button" className="jp-textbtn" onClick={() => setEditing(true)}>
              {t("docs.commentEdit")}
            </button>
          )}
          {mine && (
            <button type="button" className="jp-textbtn is-danger" onClick={() => setDeleting(true)}>
              {t("collab.delete")}
            </button>
          )}
        </div>
      )}
      {replying && (
        <div className="jp-doc-replybox">
          <CommentComposer
            label={t("docs.commentReplyTo", { name: author })}
            submitLabel={t("docs.commentReply")}
            autoFocus
            onCancel={() => setReplying(false)}
            onSubmit={saveReply}
          />
        </div>
      )}
      <ConfirmDialog
        open={deleting}
        title={t("docs.commentDeleteTitle")}
        confirmLabel={t("collab.delete")}
        busy={busy}
        onConfirm={() => void remove()}
        onClose={() => setDeleting(false)}
      >
        <p>{t("docs.commentDeleteReplyNote")}</p>
      </ConfirmDialog>
    </article>
  );
}

function DocComments({
  pageId,
  comments,
  loading,
  error,
  onRetry,
  unresolved,
  focusedComment,
  inlineDraft,
  onClearInlineDraft,
}: {
  pageId: string;
  comments: DocComment[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  unresolved: Set<string>;
  focusedComment: string | null;
  inlineDraft: PendingAnchor | null;
  onClearInlineDraft: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const roots = comments.filter((comment) => !comment.parentId);
  const inlineRoots = roots.filter((comment) => comment.anchorText && comment.anchorStart != null);
  const pageRoots = roots.filter((comment) => !(comment.anchorText && comment.anchorStart != null));
  const repliesOf = (id: string) => comments.filter((comment) => comment.parentId === id);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["docs", "comments", pageId] });
  }

  async function addInline(bodyHtml: string) {
    if (!inlineDraft) return false;
    try {
      await createDocComment(pageId, {
        body: bodyHtml,
        anchorText: inlineDraft.text,
        anchorStart: inlineDraft.start,
        anchorEnd: inlineDraft.end,
      });
      onClearInlineDraft();
      showToast({ kind: "success", title: t("docs.commentAdded") });
      await refresh();
      return true;
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.commentFailed")) });
      return false;
    }
  }

  async function addPageComment(bodyHtml: string) {
    try {
      await createDocComment(pageId, { body: bodyHtml });
      showToast({ kind: "success", title: t("docs.commentAdded") });
      await refresh();
      return true;
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.commentFailed")) });
      return false;
    }
  }

  function renderThread(root: DocComment, inline: boolean) {
    return (
      <div key={root.id} className="jp-doc-thread">
        <CommentCard
          comment={root}
          pageId={pageId}
          isRoot
          inline={inline}
          unresolved={inline && unresolved.has(root.id)}
          focused={focusedComment === root.id}
        />
        {repliesOf(root.id).map((reply) => (
          <div key={reply.id} className="jp-doc-reply">
            <CommentCard
              comment={reply}
              pageId={pageId}
              isRoot={false}
              inline={false}
              unresolved={false}
              focused={focusedComment === reply.id}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <section className="jp-docs-comments" aria-label={t("docs.comments")}>
      <div className="jp-docs-comments-head">
        <h2 className="jp-h3">
          {t("docs.comments")} <span className="jp-tab-count">{comments.length}</span>
        </h2>
      </div>
      {loading && <SkeletonBlock height={120} label={t("docs.loadingPage")} />}
      {error !== null && error !== undefined && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {apiErrorMessage(error, t("docs.commentsLoadFailed"))}
        </Alert>
      )}
      {!loading && error === null && (
        <>
          <div className="jp-docs-comments-block" id="doc-inline-comments">
            <h3 className="jp-docs-subhead">{t("docs.inlineComments")}</h3>
            {inlineDraft && (
              <div className="jp-docs-inline-draft">
                <blockquote className="jp-doc-quote">
                  <span className="jp-sr-only">{t("docs.quoteLabel")}: </span>“{inlineDraft.text}”
                </blockquote>
                <CommentComposer
                  label={t("docs.inlineComments")}
                  submitLabel={t("docs.commentAdd")}
                  autoFocus
                  onCancel={onClearInlineDraft}
                  onSubmit={addInline}
                />
              </div>
            )}
            {inlineRoots.length === 0 && !inlineDraft && <p className="jp-muted">{t("docs.noComments")}</p>}
            {inlineRoots.map((root) => renderThread(root, true))}
          </div>

          <div className="jp-docs-comments-block">
            <h3 className="jp-docs-subhead">{t("docs.pageComments")}</h3>
            <CommentComposer
              label={t("docs.pageComments")}
              submitLabel={t("docs.commentAdd")}
              onSubmit={addPageComment}
            />
            {pageRoots.length === 0 && <p className="jp-muted">{t("docs.noComments")}</p>}
            {pageRoots.map((root) => renderThread(root, false))}
          </div>
        </>
      )}
    </section>
  );
}

/* Page view ------------------------------------------------------------------------------------- */

function DocPageView({
  page,
  pages,
  startEditing,
  onSelectPage,
  onCreateChild,
  onRequestDelete,
  onDirtyChange,
}: {
  page: DocPage;
  pages: DocPageSummary[];
  startEditing: boolean;
  onSelectPage: (id: string) => void;
  onCreateChild: (page: DocPage) => void;
  onRequestDelete: (page: DocPage) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(startEditing);
  const [title, setTitle] = useState(page.title);
  const [bodyHtml, setBodyHtml] = useState(page.bodyHtml);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingAnchor, setPendingAnchor] = useState<PendingAnchor | null>(null);
  const [inlineDraft, setInlineDraft] = useState<PendingAnchor | null>(null);
  const [focusedComment, setFocusedComment] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const dirty =
    editing && (title.trim() !== page.title || sanitizeRichText(bodyHtml) !== sanitizeRichText(page.bodyHtml));

  // Let the page guard navigation away while there are unsaved edits (and warn on tab close).
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const comments = useQuery({
    queryKey: ["docs", "comments", page.id],
    queryFn: () => fetchDocComments(page.id),
    staleTime: 0,
  });
  const commentItems = useMemo(() => comments.data ?? [], [comments.data]);
  const anchors = useMemo(() => resolveAnchors(page.bodyHtml, commentItems), [page.bodyHtml, commentItems]);

  const breadcrumbs = useMemo(() => ancestorsOf(pages, page.id), [pages, page.id]);

  function startEdit() {
    setTitle(page.title);
    setBodyHtml(page.bodyHtml);
    setError(null);
    setEditing(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError(t("docs.pageTitleRequired"));
      return;
    }
    setSaving(true);
    try {
      await updateDocPage(page.id, { title: title.trim(), bodyHtml: sanitizeRichText(bodyHtml) });
      showToast({ kind: "success", title: t("docs.saved") });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["docs", "page", page.id] }),
        queryClient.invalidateQueries({ queryKey: ["docs", "pages", page.spaceId] }),
        queryClient.invalidateQueries({ queryKey: ["docs", "spaces"] }),
      ]);
      setEditing(false);
    } catch (e) {
      setError(apiErrorMessage(e, t("docs.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  const readSelection = useCallback((): PendingAnchor | null => {
    const body = bodyRef.current;
    const selection = window.getSelection();
    if (!body || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null;
    const raw = selection.toString().trim();
    if (!raw) return null;
    const quote = raw.slice(0, 500);
    const startRange = range.cloneRange();
    startRange.selectNodeContents(body);
    startRange.setEnd(range.startContainer, range.startOffset);
    const start = startRange.toString().length;
    const endRange = range.cloneRange();
    endRange.selectNodeContents(body);
    endRange.setEnd(range.endContainer, range.endOffset);
    const end = Math.min(start + quote.length, endRange.toString().length);
    if (end <= start) return null;
    const rect = range.getBoundingClientRect();
    return {
      text: quote,
      start,
      end,
      top: rect.top,
      left: Math.min(Math.max(16, rect.left + rect.width / 2), window.innerWidth - 16),
    };
  }, []);

  const handleBodyMouseUp = useCallback(
    (event: MouseEvent) => {
      if (editing) return;
      const target = event.target as HTMLElement;
      const mark = target.closest<HTMLElement>("mark[data-comment-id]");
      if (mark) {
        const id = mark.dataset.commentId ?? null;
        if (id) {
          setFocusedComment(id);
          document.getElementById(`doc-comment-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }
      // Let the click finish updating the selection first.
      window.setTimeout(() => {
        setPendingAnchor(readSelection());
      }, 0);
    },
    [editing, readSelection],
  );

  // The mouseup listener is attached natively to the rendered body, so selecting text to comment
  // works without putting handlers on static HTML.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || editing) return;
    const listener = (event: MouseEvent) => handleBodyMouseUp(event);
    body.addEventListener("mouseup", listener);
    return () => body.removeEventListener("mouseup", listener);
  }, [editing, handleBodyMouseUp]);

  function openInlineComment() {
    if (!pendingAnchor) return;
    setInlineDraft(pendingAnchor);
    setPendingAnchor(null);
    window.getSelection()?.removeAllRanges();
    window.setTimeout(() => {
      document.getElementById("doc-inline-comments")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  useEffect(() => {
    if (!inlineDraft) return;
    document.getElementById("doc-inline-comments")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [inlineDraft]);

  const metaText = page.updatedByName
    ? t("docs.updatedBy", { date: formatDateTime(page.updatedAt), name: page.updatedByName })
    : t("docs.updatedAt", { date: formatDateTime(page.updatedAt) });

  return (
    <div className="jp-docs-page">
      <header className="jp-docs-pagehead">
        <nav className="jp-docs-crumbs" aria-label={t("docs.pages")}>
          {breadcrumbs.map((crumb) => (
            <button key={crumb.id} type="button" className="jp-docs-crumb" onClick={() => onSelectPage(crumb.id)}>
              {crumb.title}
            </button>
          ))}
        </nav>
        {editing ? (
          <form className="jp-docs-edit" onSubmit={save} noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            <Field id="doc-page-title" label={t("docs.pageTitle")} required>
              <Input
                id="doc-page-title"
                value={title}
                maxLength={200}
                placeholder={t("docs.pageTitlePlaceholder")}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field id="doc-page-body" label={t("docs.bodyLabel")}>
              <RichTextEditor
                id="doc-page-body"
                label={t("docs.bodyLabel")}
                value={bodyHtml}
                onChange={(next) => setBodyHtml(next)}
                placeholder={t("docs.bodyPlaceholder")}
                minHeight={340}
                variant="full"
              />
            </Field>
            <div className="jp-docs-edit-actions">
              <Button type="submit" loading={saving}>
                {t("docs.savePage")}
              </Button>
              <Button variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
                {t("docs.cancelEdit")}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="jp-docs-titlerow">
              <h1 className="jp-docs-title">{page.title}</h1>
              <div className="jp-docs-pageactions">
                <Button icon="pencil" onClick={startEdit}>
                  {t("docs.editPage")}
                </Button>
                <Button variant="secondary" icon="plus" onClick={() => onCreateChild(page)}>
                  {t("docs.newChildPage")}
                </Button>
                <Button variant="ghost" icon="trash" onClick={() => onRequestDelete(page)}>
                  {t("docs.deletePage")}
                </Button>
              </div>
            </div>
            <p className="jp-docs-meta">{metaText}</p>

            {anchors.html.trim() ? (
              <div
                ref={bodyRef}
                className="jp-docs-body jp-richtext"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: anchors.html is built from allowlist-sanitized HTML.
                dangerouslySetInnerHTML={{ __html: anchors.html }}
              />
            ) : (
              <p className="jp-muted jp-docs-emptybody">{t("docs.emptyBody")}</p>
            )}

            {pendingAnchor && (
              <button
                type="button"
                className="jp-docs-commentbtn"
                style={{ top: `${Math.max(8, pendingAnchor.top - 44)}px`, left: `${pendingAnchor.left}px` }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={openInlineComment}
              >
                <Icon name="plus" size={14} /> {t("docs.commentSelection")}
              </button>
            )}

            <DocComments
              pageId={page.id}
              comments={commentItems}
              loading={comments.isPending}
              error={comments.isError ? comments.error : null}
              onRetry={() => void comments.refetch()}
              unresolved={anchors.unresolved}
              focusedComment={focusedComment}
              inlineDraft={inlineDraft}
              onClearInlineDraft={() => setInlineDraft(null)}
            />
          </>
        )}
      </header>
    </div>
  );
}

/* Page ------------------------------------------------------------------------------------------ */

export default function RecruiterDocsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("docs.documentTitle"));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [spaceDialog, setSpaceDialog] = useState<SpaceDialogState>(null);
  const [spaceToDelete, setSpaceToDelete] = useState<DocSpace | null>(null);
  const [deletingSpace, setDeletingSpace] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<DocPageSummary | null>(null);
  const [busyPage, setBusyPage] = useState(false);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);
  const [pageDirty, setPageDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{ run: () => void } | null>(null);

  const spaces = useQuery({ queryKey: ["docs", "spaces"], queryFn: fetchDocSpaces, staleTime: 0 });
  const spaceList = useMemo(() => spaces.data ?? [], [spaces.data]);
  const spaceParam = params.get("space");
  const pageParam = params.get("page");
  // An explicit space id that the cache has not caught up with yet must not fall back to the first
  // space: falling back would rewrite the URL and make the next action target the wrong space.
  const currentSpace = spaceParam
    ? (spaceList.find((space) => space.id === spaceParam) ?? null)
    : (spaceList[0] ?? null);

  const pages = useQuery({
    queryKey: ["docs", "pages", currentSpace?.id],
    queryFn: () => fetchDocPages(currentSpace!.id),
    enabled: Boolean(currentSpace),
    staleTime: 0,
  });
  const pageList = useMemo(() => pages.data ?? [], [pages.data]);

  const page = useQuery({
    queryKey: ["docs", "page", pageParam],
    queryFn: () => fetchDocPage(pageParam!),
    enabled: Boolean(pageParam),
    staleTime: 0,
    retry: (count, error) => httpStatus(error) !== 404 && count < 1,
  });

  const setLocation = useCallback(
    (spaceId: string | null, pageId: string | null) => {
      const next = new URLSearchParams();
      if (spaceId) next.set("space", spaceId);
      if (pageId) next.set("page", pageId);
      setParams(next, { replace: true });
    },
    [setParams],
  );

  // Canonicalise the space in the URL once the space list has settled: pick the first space when
  // none is named, and fall back only after a refetch confirms the named space is gone.
  useEffect(() => {
    if (!spaces.data || spaces.isFetching) return;
    if (spaceParam && !spaceList.some((space) => space.id === spaceParam)) {
      setLocation(spaceList[0]?.id ?? null, null);
      return;
    }
    if (!spaceParam && spaceList.length > 0) setLocation(spaceList[0].id, null);
  }, [spaces.data, spaces.isFetching, spaceList, spaceParam, setLocation]);

  // A page id that is not in the open space's tree (stale link, deleted elsewhere) falls back to
  // the first page once the tree has finished loading.
  useEffect(() => {
    if (!currentSpace || !pages.data || pages.isFetching || !pageParam) return;
    if (!pages.data.some((item) => item.id === pageParam)) {
      const first = [...pages.data].sort(bySort)[0] ?? null;
      setLocation(currentSpace.id, first?.id ?? null);
    }
  }, [currentSpace, pages.data, pages.isFetching, pageParam, setLocation]);

  // Auto-open the first page of a space that has pages and no selection yet.
  useEffect(() => {
    if (!currentSpace || !pages.data || pageParam || pages.data.length === 0) return;
    const first = [...pages.data].sort(bySort)[0];
    if (first) setLocation(currentSpace.id, first.id);
  }, [currentSpace, pages.data, pageParam, setLocation]);

  function guardLeave(run: () => void) {
    if (pageDirty) setPendingLeave({ run });
    else run();
  }

  // While a page has unsaved edits, intercept clicks on any in-app link (sidebar, logo, account menu)
  // so leaving Docs goes through the same confirmation instead of silently discarding the draft.
  useEffect(() => {
    if (!pageDirty) return;
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const current = `${window.location.pathname}${window.location.search}`;
      if (`${url.pathname}${url.search}` === current) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingLeave({ run: () => navigate(`${url.pathname}${url.search}${url.hash}`) });
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pageDirty, navigate]);

  function selectSpace(spaceId: string) {
    if (spaceId === currentSpace?.id) return;
    guardLeave(() => {
      const target = spaceList.find((space) => space.id === spaceId);
      setLocation(spaceId, null);
      if (target) {
        const cached = queryClient.getQueryData<DocPageSummary[]>(["docs", "pages", spaceId]);
        if (cached && cached.length > 0) {
          const first = [...cached].sort(bySort)[0];
          setLocation(spaceId, first.id);
        }
      }
    });
  }

  function selectPage(pageId: string) {
    if (pageId === pageParam) return;
    guardLeave(() => {
      const target = pageList.find((item) => item.id === pageId);
      const spaceId = target?.spaceId ?? currentSpace?.id ?? null;
      setJustCreatedId(null);
      setLocation(spaceId, pageId);
    });
  }

  async function createPage(parentId: string | null) {
    if (!currentSpace) return;
    setBusyPage(true);
    try {
      const created = await createDocPage(currentSpace.id, {
        title: t("docs.newPageTitle"),
        parentId,
        bodyHtml: "",
      });
      if (parentId) {
        setCollapsed((current) => {
          if (!current.has(parentId)) return current;
          const next = new Set(current);
          next.delete(parentId);
          return next;
        });
      }
      setJustCreatedId(created.id);
      await queryClient.invalidateQueries({ queryKey: ["docs", "pages", currentSpace.id] });
      await queryClient.invalidateQueries({ queryKey: ["docs", "spaces"] });
      setLocation(currentSpace.id, created.id);
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.createPageFailed")) });
    } finally {
      setBusyPage(false);
    }
  }

  async function removePage(target: DocPageSummary) {
    setBusyPage(true);
    try {
      await deleteDocPage(target.id);
      setPendingDelete(null);
      showToast({ kind: "success", title: t("docs.pageDeleted") });
      const removed = subtreeIds(pageList, target.id);
      const next = pageList.filter((item) => !removed.has(item.id)).sort(bySort)[0] ?? null;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["docs", "pages", currentSpace?.id] }),
        queryClient.invalidateQueries({ queryKey: ["docs", "spaces"] }),
      ]);
      if (pageParam && removed.has(pageParam)) {
        setJustCreatedId(null);
        setLocation(currentSpace?.id ?? null, next?.id ?? null);
      }
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.deletePageFailed")) });
    } finally {
      setBusyPage(false);
    }
  }

  async function movePage(pageId: string, parentId: string | null, position: number) {
    try {
      await moveDocPage(pageId, { parentId, position });
      await queryClient.invalidateQueries({ queryKey: ["docs", "pages", currentSpace?.id] });
      if (parentId) {
        setCollapsed((current) => {
          if (!current.has(parentId)) return current;
          const next = new Set(current);
          next.delete(parentId);
          return next;
        });
      }
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.moveFailed")) });
      await queryClient.invalidateQueries({ queryKey: ["docs", "pages", currentSpace?.id] });
    }
  }

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSpaceSaved(space: DocSpace, created: boolean) {
    setSpaceDialog(null);
    showToast({ kind: "success", title: t(created ? "docs.spaceCreated" : "docs.spaceSaved") });
    // Update the cache before touching the URL so the new space resolves immediately.
    queryClient.setQueryData<DocSpace[]>(["docs", "spaces"], (old) =>
      created
        ? [...(old ?? []), space]
        : (old ?? []).map((item) => (item.id === space.id ? { ...item, ...space } : item)),
    );
    void queryClient.invalidateQueries({ queryKey: ["docs", "spaces"] });
    if (created) guardLeave(() => setLocation(space.id, null));
  }

  async function removeSpace() {
    if (!spaceToDelete) return;
    setDeletingSpace(true);
    try {
      const id = spaceToDelete.id;
      await deleteDocSpace(id);
      setSpaceToDelete(null);
      showToast({ kind: "success", title: t("docs.spaceDeleted") });
      const remaining = spaceList.filter((space) => space.id !== id);
      queryClient.setQueryData<DocSpace[]>(["docs", "spaces"], remaining);
      queryClient.removeQueries({ queryKey: ["docs", "pages", id] });
      await queryClient.invalidateQueries({ queryKey: ["docs", "spaces"] });
      if (currentSpace?.id === id || spaceParam === id) setLocation(remaining[0]?.id ?? null, null);
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("docs.spaceDeleteFailed")) });
    } finally {
      setDeletingSpace(false);
    }
  }

  const openPageDelete = (target: DocPageSummary) => guardLeave(() => setPendingDelete(target));

  return (
    <RecruiterShell
      title={t("docs.title")}
      lead={t("docs.lead")}
      className="jp-docs-shell"
      actions={
        <Button icon="plus" onClick={() => setSpaceDialog({ mode: "create" })}>
          {t("docs.newSpace")}
        </Button>
      }
    >
      {spaces.isPending && <SkeletonBlock height={320} label={t("docs.loadingSpaces")} />}
      {spaces.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void spaces.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {apiErrorMessage(spaces.error, t("docs.spacesLoadFailed"))}
        </Alert>
      )}

      {spaces.data && spaceList.length === 0 && (
        <EmptyState
          title={t("docs.noSpaces")}
          action={
            <Button icon="plus" onClick={() => setSpaceDialog({ mode: "create" })}>
              {t("docs.newSpace")}
            </Button>
          }
        >
          {t("docs.noSpacesText")}
        </EmptyState>
      )}

      {currentSpace && (
        <div className="jp-docs">
          <aside className="jp-docs-tree" aria-label={t("docs.spacePages")}>
            <div className="jp-docs-spacebar">
              <label className="jp-sr-only" htmlFor="doc-space-picker">
                {t("docs.spacePicker")}
              </label>
              <select
                id="doc-space-picker"
                className="jp-input"
                value={currentSpace.id}
                onChange={(event) => void selectSpace(event.target.value)}
              >
                {spaceList.map((space) => (
                  <option key={space.id} value={space.id}>
                    {space.name}
                  </option>
                ))}
              </select>
              <ActionMenu
                label={t("docs.actionsOf", { title: currentSpace.name })}
                items={[
                  {
                    label: t("docs.editSpace"),
                    icon: "pencil",
                    onSelect: () => setSpaceDialog({ mode: "edit", space: currentSpace }),
                  },
                  {
                    label: t("docs.deleteSpace"),
                    icon: "trash",
                    tone: "danger",
                    onSelect: () => setSpaceToDelete(currentSpace),
                  },
                ]}
              />
            </div>
            {currentSpace.description && <p className="jp-docs-spacedesc">{currentSpace.description}</p>}
            <div className="jp-docs-treehead">
              <span>{t("docs.pages")}</span>
              <Button
                variant="secondary"
                size="sm"
                icon="plus"
                loading={busyPage}
                onClick={() => guardLeave(() => void createPage(null))}
              >
                {t("docs.newPage")}
              </Button>
            </div>
            {pages.isPending && <SkeletonBlock height={160} label={t("docs.loadingPages")} />}
            {pages.isError && (
              <Alert
                tone="error"
                action={
                  <Button variant="secondary" size="sm" onClick={() => void pages.refetch()}>
                    {t("jobs.retry")}
                  </Button>
                }
              >
                {apiErrorMessage(pages.error, t("docs.pagesLoadFailed"))}
              </Alert>
            )}
            {pages.data && pageList.length === 0 && (
              <div className="jp-docs-emptytree">
                <p className="jp-muted">{t("docs.noPages")}</p>
                <p className="jp-muted">{t("docs.noPagesText")}</p>
              </div>
            )}
            {pages.data && pageList.length > 0 && (
              <PageTree
                pages={pageList}
                selectedId={pageParam}
                collapsed={collapsed}
                onToggle={toggle}
                onSelect={selectPage}
                onMove={(pageId, parentId, position) => void movePage(pageId, parentId, position)}
                onAddChild={(target) => guardLeave(() => void createPage(target.id))}
                onDelete={openPageDelete}
              />
            )}
            {pageList.length > 0 && <p className="jp-docs-hint jp-muted">{t("docs.dropHint")}</p>}
          </aside>

          <section className="jp-docs-main">
            {!pageParam && <EmptyState title={t("docs.noPageSelected")}>{t("docs.noPageSelectedText")}</EmptyState>}
            {pageParam && page.isPending && <SkeletonBlock height={360} label={t("docs.loadingPage")} />}
            {pageParam && page.isError && (
              <div className="jp-docs-notfound">
                {httpStatus(page.error) === 404 ? (
                  <EmptyState
                    title={t("docs.pageNotFound")}
                    action={
                      <Button variant="secondary" onClick={() => setLocation(currentSpace.id, pageList[0]?.id ?? null)}>
                        {t("docs.noPageSelected")}
                      </Button>
                    }
                  >
                    {t("docs.pageNotFoundText")}
                  </EmptyState>
                ) : (
                  <Alert
                    tone="error"
                    action={
                      <Button variant="secondary" onClick={() => void page.refetch()}>
                        {t("jobs.retry")}
                      </Button>
                    }
                  >
                    {apiErrorMessage(page.error, t("docs.pageLoadFailed"))}
                  </Alert>
                )}
              </div>
            )}
            {pageParam && page.data && (
              <DocPageView
                key={page.data.id}
                page={page.data}
                pages={pageList}
                startEditing={justCreatedId === page.data.id}
                onSelectPage={selectPage}
                onCreateChild={(target) => guardLeave(() => void createPage(target.id))}
                onRequestDelete={openPageDelete}
                onDirtyChange={setPageDirty}
              />
            )}
          </section>
        </div>
      )}

      <SpaceDialog state={spaceDialog} onClose={() => setSpaceDialog(null)} onSaved={handleSpaceSaved} />

      <ConfirmDialog
        open={spaceToDelete !== null}
        title={t("docs.deleteSpaceTitle")}
        confirmLabel={t("docs.deleteSpace")}
        busy={deletingSpace}
        onConfirm={() => void removeSpace()}
        onClose={() => setSpaceToDelete(null)}
      >
        <p>{t("docs.deleteSpaceText", { name: spaceToDelete?.name ?? "" })}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("docs.deletePageTitle")}
        confirmLabel={t("docs.deletePage")}
        busy={busyPage}
        onConfirm={() => pendingDelete && void removePage(pendingDelete)}
        onClose={() => setPendingDelete(null)}
      >
        <p>{t("docs.deletePageText", { title: pendingDelete?.title ?? "" })}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingLeave !== null}
        title={t("docs.unsavedTitle")}
        confirmLabel={t("docs.unsavedLeave")}
        cancelLabel={t("docs.unsavedStay")}
        tone="primary"
        onConfirm={() => {
          const action = pendingLeave?.run;
          setPendingLeave(null);
          setPageDirty(false);
          action?.();
        }}
        onClose={() => setPendingLeave(null)}
      >
        <p>{t("docs.unsavedText")}</p>
      </ConfirmDialog>
    </RecruiterShell>
  );
}
