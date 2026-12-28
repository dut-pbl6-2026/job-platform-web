import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { decorateMentionTokens, richTextToPlain, sanitizeRichText } from "../lib/richText";
import { cx } from "./ui";

type ToolKey = "bold" | "italic" | "underline" | "strikeThrough" | "insertUnorderedList" | "insertOrderedList";

export type RichMentionCandidate = { id: string; name: string; detail?: string };

const MENTION_TOKEN = /@\[([^\]\r\n]{1,100})\]\(([0-9a-fA-F-]{36})\)/g;

/** Stored mention tokens ("@[Name](id)") become atomic chips while editing. */
function decorateMentions(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const text = node.nodeValue ?? "";
    if (!text.includes("@[")) continue;
    const fragment = document.createDocumentFragment();
    let last = 0;
    for (const match of text.matchAll(MENTION_TOKEN)) {
      const index = match.index ?? 0;
      if (index > last) fragment.append(text.slice(last, index));
      const chip = document.createElement("span");
      chip.className = "jp-mention";
      chip.dataset.mentionId = match[2];
      chip.contentEditable = "false";
      chip.textContent = `@${match[1]}`;
      fragment.append(chip);
      last = index + match[0].length;
    }
    if (last === 0) continue;
    if (last < text.length) fragment.append(text.slice(last));
    node.replaceWith(fragment);
  }
}

/** Chips turn back into the stored token form, then the HTML is allowlist-sanitized. */
function serializeEditor(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll<HTMLElement>(".jp-mention[data-mention-id]").forEach((chip) => {
    const name = (chip.textContent ?? "").replace(/^@/, "");
    chip.replaceWith(document.createTextNode(`@[${name}](${chip.dataset.mentionId ?? ""})`));
  });
  return sanitizeRichText(clone.innerHTML);
}

function selectionInside(el: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return el.contains(range.startContainer) ? range : null;
}

/** Text before the caret inside the editable, with chips contributing their visible "@Name". */
function textBeforeCaret(el: HTMLElement, range: Range): string {
  const before = range.cloneRange();
  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString();
}

function rangeFromOffsets(root: HTMLElement, start: number, end: number): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let position = 0;
  let startSet = false;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const next = position + node.length;
    if (!startSet && start <= next && start >= position) {
      range.setStart(node, start - position);
      startSet = true;
    }
    if (startSet && end <= next) {
      range.setEnd(node, Math.max(0, end - position));
      return range;
    }
    position = next;
    node = walker.nextNode() as Text | null;
  }
  return null;
}

type Props = {
  id: string;
  /** Accessible name for the editable area. */
  label: string;
  value: string;
  onChange: (html: string, plainText: string) => void;
  placeholder?: string;
  minHeight?: number;
  disabled?: boolean;
  className?: string;
  /** `full` adds headings, quote, code block and divider for long-form docs. */
  variant?: "basic" | "full";
  /** When set, typing "@" suggests these colleagues; the picked chip is stored as "@[Name](id)". */
  mentions?: RichMentionCandidate[];
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

/**
 * Lightweight rich-text editor on a contentEditable surface, with no dependency. Output is
 * allowlist-sanitized HTML; the toolbar is icon/text buttons (aria-pressed for inline marks).
 */
export function RichTextEditor({
  id,
  label,
  value,
  onChange,
  placeholder,
  minHeight = 140,
  disabled = false,
  className,
  variant = "basic",
  mentions,
  onKeyDown,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: Props) {
  const { t } = useTranslation();
  const input = useRef<HTMLDivElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const lastHtml = useRef<string | null>(null);
  const savedRange = useRef<Range | null>(null);
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [block, setBlock] = useState("p");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [mentionQuery, setMentionQuery] = useState<{ query: string; index: number } | null>(null);

  const syncEmpty = useCallback(() => {
    const el = input.current;
    if (!el) return;
    el.dataset.empty = richTextToPlain(el.innerHTML).length === 0 ? "true" : "false";
  }, []);

  // External value changes (template applied, edit cancelled) replace the editable content.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    if (value !== lastHtml.current) {
      const safe = sanitizeRichText(value);
      el.innerHTML = safe;
      if (mentions && safe.includes("@[")) decorateMentions(el);
      lastHtml.current = serializeEditor(el);
      syncEmpty();
    }
  }, [value, mentions, syncEmpty]);

  useEffect(() => {
    syncEmpty();
  }, [syncEmpty]);

  function emit() {
    const el = input.current;
    if (!el) return;
    const html = serializeEditor(el);
    lastHtml.current = html;
    syncEmpty();
    onChange(html, richTextToPlain(html));
  }

  function refreshActive() {
    const el = input.current;
    const range = el ? selectionInside(el) : null;
    if (!el || !range) return;
    try {
      setActive({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strikeThrough: document.queryCommandState("strikeThrough"),
        insertUnorderedList: document.queryCommandState("insertUnorderedList"),
        insertOrderedList: document.queryCommandState("insertOrderedList"),
      });
    } catch {
      // queryCommandState is not available everywhere; toolbar buttons still work.
    }
    const anchor =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as Element)
        : range.startContainer.parentElement;
    const found = anchor?.closest("h2, h3, blockquote, pre, p");
    setBlock(found && el.contains(found) ? found.tagName.toLowerCase() : "p");
  }

  function run(command: ToolKey | "removeFormat") {
    const el = input.current;
    if (!el || disabled) return;
    el.focus();
    document.execCommand(command, false);
    emit();
    refreshActive();
  }

  function setBlockFormat(tag: "p" | "h2" | "h3" | "blockquote" | "pre") {
    const el = input.current;
    if (!el || disabled) return;
    el.focus();
    document.execCommand("formatBlock", false, `<${tag}>`);
    emit();
    refreshActive();
  }

  function insertDivider() {
    const el = input.current;
    if (!el || disabled) return;
    el.focus();
    document.execCommand("insertHorizontalRule", false);
    emit();
  }

  function openLink() {
    const el = input.current;
    if (!el || disabled) return;
    const range = selectionInside(el);
    if (range) savedRange.current = range.cloneRange();
    setLinkUrl("https://");
    setLinkOpen(true);
    requestAnimationFrame(() => linkInput.current?.focus());
  }

  function applyLink() {
    const el = input.current;
    if (!el) return;
    let url = linkUrl.trim();
    if (!url) {
      setLinkOpen(false);
      return;
    }
    if (!/^(https?:|mailto:)/i.test(url)) url = `https://${url}`;
    el.focus();
    const selection = window.getSelection();
    if (savedRange.current && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange.current);
    }
    const hasSelection = selection && !selection.isCollapsed && el.contains(selection.anchorNode);
    if (hasSelection) {
      document.execCommand("createLink", false, url);
    } else {
      const safe = url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      document.execCommand("insertHTML", false, `<a href="${safe}">${safe}</a>&nbsp;`);
    }
    emit();
    savedRange.current = null;
    setLinkOpen(false);
    setLinkUrl("");
  }

  const mentionCandidates = mentions ?? [];
  const mentionMatches =
    mentionQuery === null || mentionCandidates.length === 0
      ? []
      : mentionCandidates
          .filter((person) =>
            `${person.name} ${person.detail ?? ""}`.toLowerCase().includes(mentionQuery.query.toLowerCase()),
          )
          .slice(0, 5);

  function detectMention() {
    if (!mentions || mentions.length === 0) return;
    const el = input.current;
    const range = el ? selectionInside(el) : null;
    if (!el || !range) return setMentionQuery(null);
    const before = textBeforeCaret(el, range);
    const match = /(?:^|\s)@([^@\n]{0,30})$/.exec(before);
    setMentionQuery(match ? { query: match[1], index: 0 } : null);
  }

  function pickMention(person: RichMentionCandidate) {
    const el = input.current;
    if (!el) return;
    el.focus();
    const range = selectionInside(el);
    if (!range) return;
    const before = textBeforeCaret(el, range);
    const match = /(?:^|\s)@([^@\n]{0,30})$/.exec(before);
    if (!match) {
      setMentionQuery(null);
      return;
    }
    const caret = before.length;
    const start = caret - match[1].length - 1;
    const removal = rangeFromOffsets(el, start, caret);
    if (removal) {
      removal.deleteContents();
      removal.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(removal);
    }
    const selection = window.getSelection();
    const chip = document.createElement("span");
    chip.className = "jp-mention";
    chip.dataset.mentionId = person.id;
    chip.contentEditable = "false";
    chip.textContent = `@${person.name}`;
    if (selection && selection.rangeCount > 0) {
      const target = selection.getRangeAt(0);
      target.insertNode(chip);
      const space = document.createTextNode("\u00a0");
      chip.after(space);
      target.setStartAfter(space);
      target.collapse(true);
      selection.removeAllRanges();
      selection.addRange(target);
    }
    setMentionQuery(null);
    emit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (mentionMatches.length > 0 && mentionQuery) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setMentionQuery({
          ...mentionQuery,
          index: (mentionQuery.index + delta + mentionMatches.length) % mentionMatches.length,
        });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pickMention(mentionMatches[mentionQuery.index % mentionMatches.length]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMentionQuery(null);
        return;
      }
    }
    onKeyDown?.(event);
  }

  const tools: { command: ToolKey; label: string; content: ReactNode }[] = [
    { command: "bold", label: t("richText.bold"), content: <strong>B</strong> },
    { command: "italic", label: t("richText.italic"), content: <em>I</em> },
    { command: "underline", label: t("richText.underline"), content: <u>U</u> },
    ...(variant === "full"
      ? [{ command: "strikeThrough" as const, label: t("richText.strike"), content: <s>S</s> }]
      : []),
    { command: "insertUnorderedList", label: t("richText.bulletList"), content: "•" },
    { command: "insertOrderedList", label: t("richText.numberedList"), content: "1." },
  ];

  return (
    <div className={cx("jp-rte", disabled && "is-disabled", className)}>
      <div className="jp-rte-bar" role="toolbar" aria-label={t("richText.toolbar")}>
        {variant === "full" && (
          <>
            <select
              className="jp-rte-block"
              aria-label={t("richText.paragraph")}
              value={block === "h2" || block === "h3" || block === "blockquote" || block === "pre" ? block : "p"}
              disabled={disabled}
              onChange={(event) => setBlockFormat(event.target.value as "p" | "h2" | "h3" | "blockquote" | "pre")}
            >
              <option value="p">{t("richText.paragraph")}</option>
              <option value="h2">{t("richText.heading2")}</option>
              <option value="h3">{t("richText.heading3")}</option>
              <option value="blockquote">{t("richText.quote")}</option>
              <option value="pre">{t("richText.code")}</option>
            </select>
            <span className="jp-rte-sep" aria-hidden="true" />
          </>
        )}
        {tools.map((tool) => (
          <button
            key={tool.command}
            type="button"
            className={cx("jp-rte-btn", active[tool.command] && "is-active")}
            aria-label={tool.label}
            aria-pressed={Boolean(active[tool.command])}
            title={tool.label}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(tool.command)}
          >
            {tool.content}
          </button>
        ))}
        <span className="jp-rte-sep" aria-hidden="true" />
        <button
          type="button"
          className="jp-rte-btn jp-rte-btn--text"
          aria-label={t("richText.link")}
          title={t("richText.link")}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={openLink}
        >
          {t("richText.link")}
        </button>
        <button
          type="button"
          className="jp-rte-btn jp-rte-btn--text"
          aria-label={t("richText.clear")}
          title={t("richText.clear")}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => run("removeFormat")}
        >
          {t("richText.clear")}
        </button>
        {variant === "full" && (
          <button
            type="button"
            className="jp-rte-btn"
            aria-label={t("richText.divider")}
            title={t("richText.divider")}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={insertDivider}
          >
            ―
          </button>
        )}
      </div>

      {linkOpen && (
        <div className="jp-rte-link">
          <input
            ref={linkInput}
            className="jp-input"
            value={linkUrl}
            placeholder="https://..."
            aria-label={t("richText.linkUrl")}
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
              if (event.key === "Escape") setLinkOpen(false);
            }}
          />
          <button type="button" className="jp-btn jp-btn--primary jp-btn--sm" onClick={applyLink}>
            {t("richText.linkApply")}
          </button>
          <button type="button" className="jp-btn jp-btn--ghost jp-btn--sm" onClick={() => setLinkOpen(false)}>
            {t("common.cancel")}
          </button>
        </div>
      )}

      <div
        ref={input}
        id={id}
        className="jp-rte-input"
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        tabIndex={disabled ? -1 : 0}
        aria-multiline="true"
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        data-placeholder={placeholder ?? ""}
        data-empty="true"
        style={{ minHeight: `${minHeight}px` }}
        onInput={() => {
          emit();
          detectMention();
        }}
        onBlur={() => {
          emit();
          setMentionQuery(null);
        }}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onFocus={refreshActive}
        onKeyDown={handleKeyDown}
      />

      {mentionMatches.length > 0 && mentionQuery && (
        <ul className="jp-rte-mentions" aria-label={t("collab.notes.mentionList")}>
          {mentionMatches.map((person, index) => (
            <li key={person.id}>
              <button
                type="button"
                className={cx(index === mentionQuery.index % mentionMatches.length && "is-active")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickMention(person)}
              >
                <strong>{person.name}</strong>
                {person.detail && <span>{person.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Renders stored rich HTML safely (allowlist-sanitized before insertion). */
export function RichTextView({
  html,
  className,
  mentions = false,
}: {
  html: string;
  className?: string;
  /** Turn stored "@[Name](id)" tokens into mention chips after sanitizing. */
  mentions?: boolean;
}) {
  const safe = sanitizeRichText(html);
  if (!safe) return null;
  const output = mentions ? decorateMentionTokens(safe) : safe;
  return (
    <div
      className={cx("jp-richtext", className)}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: allowed tags and attributes only after sanitizeRichText.
      dangerouslySetInnerHTML={{ __html: output }}
    />
  );
}
