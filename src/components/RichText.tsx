import type { ReactNode } from "react";

const BULLET = /^(?:- |\* |• )/;
// **bold**, or _italic_ on word boundaries so identifiers such as snake_case stay literal.
const RUN = /\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![\p{L}\p{N}])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}])/u;

function runs(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  for (let match = RUN.exec(rest); match; match = RUN.exec(rest)) {
    if (match.index > 0) out.push(rest.slice(0, match.index));
    out.push(
      match[1] !== undefined ? <strong key={key++}>{runs(match[1])}</strong> : <em key={key++}>{runs(match[2])}</em>,
    );
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest) out.push(rest);
  return out;
}

/** The description subset the CV renderer understands: bullet lines, **bold** and _italic_. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks: { id: number; bullet: boolean; lines: { id: number; text: string }[] }[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const bullet = BULLET.test(line);
    const content = { id: index, text: bullet ? line.replace(BULLET, "").trim() : line };
    const last = blocks[blocks.length - 1];
    if (bullet && last?.bullet) last.lines.push(content);
    else blocks.push({ id: index, bullet, lines: [content] });
  });

  return (
    <div className={className ? `jp-rich ${className}` : "jp-rich"}>
      {blocks.map((block) =>
        block.bullet ? (
          <ul key={block.id}>
            {block.lines.map((line) => (
              <li key={line.id}>{runs(line.text)}</li>
            ))}
          </ul>
        ) : (
          <p key={block.id}>{runs(block.lines[0].text)}</p>
        ),
      )}
    </div>
  );
}
