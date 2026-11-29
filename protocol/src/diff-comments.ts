export type DiffSide = 'old' | 'new';

export type DiffComment = { id: string; path: string; from: number | null; to: number | null; side?: { from: DiffSide; to: DiffSide }; diff: string; diffId?: string; quote: string[]; text: string };

export type DiffLineRef = { side: DiffSide; number: number; text: string };

const head = '**Diff comment**';

const place = (comment: Pick<DiffComment, 'path' | 'from' | 'to'>): string => (comment.from === null ? comment.path : `${comment.path}:${comment.from}${comment.to !== null && comment.to !== comment.from ? `-${comment.to}` : ''}`);

export function commentsPrompt(comments: readonly DiffComment[]): string {
  return comments
    .map((comment) => [`${head} · \`${place(comment)}\` · ${comment.diff}`, ...comment.quote.map((line) => `> ${line}`), '', comment.text].join('\n'))
    .join('\n\n---\n\n');
}

const headLine = /^\*\*Diff comment\*\* · `(.+?)(?::(\d+)(?:-(\d+))?)?` · (.+)$/;

export function parseCommentsPrompt(text: string): DiffComment[] | null {
  if (!text.startsWith(head)) return null;
  const comments: DiffComment[] = [];
  for (const [index, block] of text.split('\n\n---\n\n').entries()) {
    const lines = block.split('\n');
    const found = headLine.exec(lines[0] ?? '');
    if (found === null) return null;
    const quote: string[] = [];
    let at = 1;
    while (at < lines.length && (lines[at] ?? '').startsWith('> ')) quote.push((lines[at++] ?? '').slice(2));
    if (lines[at] === '') at++;
    const from = found[2] === undefined ? null : Number(found[2]);
    comments.push({ id: String(index), path: found[1] as string, from, to: found[3] === undefined ? from : Number(found[3]), diff: found[4] as string, quote, text: lines.slice(at).join('\n') });
  }
  return comments;
}

export function isOutdated(comment: Pick<DiffComment, 'from' | 'quote' | 'side'>, lines: readonly DiffLineRef[] | null): boolean {
  if (comment.from === null || lines === null) return false;
  const side = comment.side?.from ?? 'new';
  const start = lines.findIndex((line) => line.side === side && line.number === comment.from);
  return comment.quote.some((text, index) => start < 0 || lines[start + index]?.text !== text);
}
