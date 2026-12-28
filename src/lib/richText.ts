/**
 * Rich-text helpers shared by the editor, the inbox, email templates and application notes.
 * Sanitizing is allowlist based: only the tags the editor produces survive, every attribute except a
 * safe href on links is dropped, and dangerous containers are removed with their content.
 */

const ALLOWED_TAGS = new Set([
  "P",
  "BR",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "S",
  "UL",
  "OL",
  "LI",
  "A",
  "BLOCKQUOTE",
  "CODE",
  "PRE",
  "H2",
  "H3",
  "H4",
  "DIV",
  "HR",
]);

const DROP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "FORM",
  "INPUT",
  "BUTTON",
  "TEXTAREA",
  "SELECT",
  "META",
  "LINK",
  "SVG",
  "MATH",
  "TEMPLATE",
  "NOSCRIPT",
  "IMG",
  "VIDEO",
  "AUDIO",
  "SOURCE",
  "CANVAS",
]);

function safeHref(href: string | null): string | null {
  if (!href) return null;
  const value = href.trim();
  return /^(https?:|mailto:)/i.test(value) ? value : null;
}

function clean(parent: Node) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.remove();
      continue;
    }
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (DROP_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    clean(el);
    if (!ALLOWED_TAGS.has(tag)) {
      el.replaceWith(...[...el.childNodes]);
      continue;
    }
    const href = tag === "A" ? el.getAttribute("href") : null;
    for (const attr of [...el.attributes]) el.removeAttribute(attr.name);
    if (tag === "A") {
      const safe = safeHref(href);
      if (safe) {
        el.setAttribute("href", safe);
        el.setAttribute("rel", "noopener noreferrer");
        el.setAttribute("target", "_blank");
      } else {
        el.replaceWith(...[...el.childNodes]);
      }
    }
  }
}

/** Allowlist-sanitized HTML, safe to send to the API or render with dangerouslySetInnerHTML. */
export function sanitizeRichText(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  clean(doc.body);
  return doc.body.innerHTML.trim();
}

/** Plain-text version of rich HTML (paragraphs and line breaks become newlines). */
export function richTextToPlain(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const br of doc.body.querySelectorAll("br")) br.replaceWith("\n");
  for (const el of doc.body.querySelectorAll("p, div, li, blockquote, h2, h3, h4, pre")) el.append("\n");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

export function isRichTextEmpty(html: string): boolean {
  return richTextToPlain(html).length === 0;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function hasHtmlMarkup(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}

/** Plain text (newlines, {{placeholders}}) → simple rich HTML: one paragraph per blank-line block. */
export function textToRichHtml(text: string): string {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (blocks.length === 0) return "";
  return blocks.map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`).join("");
}

/** A saved template body is either rich HTML (new ones) or plain text (older ones / seed data). */
export function templateToRichHtml(body: string): string {
  return hasHtmlMarkup(body) ? sanitizeRichText(body) : textToRichHtml(body);
}

/**
 * Replaces stored "@[Name](id)" mention tokens in already-sanitized HTML with mention spans for
 * display. New spans are created after sanitizing, so the output is still safe to render.
 */
export function decorateMentionTokens(safeHtml: string): string {
  if (!safeHtml.includes("@[")) return safeHtml;
  const doc = new DOMParser().parseFromString(`<body>${safeHtml}</body>`, "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const token = /@\[([^\]\r\n]{1,100})\]\(([0-9a-fA-F-]{36})\)/g;
  for (const node of nodes) {
    const text = node.nodeValue ?? "";
    if (!text.includes("@[")) continue;
    token.lastIndex = 0;
    let match = token.exec(text);
    if (!match) continue;
    const fragment = doc.createDocumentFragment();
    let last = 0;
    while (match) {
      const index = match.index;
      if (index > last) fragment.append(text.slice(last, index));
      const span = doc.createElement("span");
      span.className = "jp-mention";
      span.textContent = `@${match[1]}`;
      fragment.append(span);
      last = index + match[0].length;
      match = token.exec(text);
    }
    if (last < text.length) fragment.append(text.slice(last));
    node.replaceWith(fragment);
  }
  return doc.body.innerHTML;
}
