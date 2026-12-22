export type DiffHunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] };

export type DiffLine = { kind: ' ' | '+' | '-'; text: string; old: number | null; now: number | null; hunk: number; noEnd?: true };

export function linesOfHunks(hunks: readonly DiffHunk[]): DiffLine[] {
  return hunks.flatMap((hunk, index) => {
    let old = hunk.oldStart;
    let now = hunk.newStart;
    const lines: DiffLine[] = [];
    for (const text of hunk.lines) {
      const last = lines.at(-1);
      if (text.startsWith('\\')) {
        if (last !== undefined) last.noEnd = true;
        continue;
      }
      const kind = text[0] === '+' || text[0] === '-' ? text[0] : ' ';
      lines.push({ kind, text: text.slice(1), old: kind === '+' ? null : old, now: kind === '-' ? null : now, hunk: index });
      if (kind !== '+') old++;
      if (kind !== '-') now++;
    }
    return lines;
  });
}

export type DiffCounts = { files: number; added: number; removed: number };

export type FileChange = {
  path: string;
  hunks: DiffHunk[];
  added: number;
  removed: number;
  created: boolean;
  deleted: boolean;
  partial: boolean;
  subagent: boolean;
  subagentOnly: boolean;
  outside: boolean;
  binary: { oldSize: number; newSize: number; large?: true } | null;
};

export type TurnChange = { id: string; index: number; prompt: string; tools: string[]; files: FileChange[] };

export type SessionChanges = { session: FileChange[]; turns: TurnChange[] };

export function countsOf(files: readonly FileChange[]): DiffCounts {
  return { files: files.length, added: files.reduce((sum, file) => sum + file.added, 0), removed: files.reduce((sum, file) => sum + file.removed, 0) };
}

const unquote = (name: string): string => (name.startsWith('"') ? (JSON.parse(name) as string) : name);

function joinPath(top: string, name: string): string {
  if (top === '') return name;
  const separator = top.includes('\\') || !top.includes('/') ? '\\' : '/';
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  return [top.replace(/[\\/]+$/, ''), ...parts].join(separator);
}

const headerName = (text: string): string => unquote(text.replace(/\t$/, ''));

export function parseGitDiff(output: string, top: string, keepReturns = false): FileChange[] {
  const files: FileChange[] = [];
  let file: FileChange | null = null;
  let hunk: DiffHunk | null = null;
  let oldPath: string | null = null;
  for (const line of output.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = { path: '', hunks: [], added: 0, removed: 0, created: false, deleted: false, partial: false, subagent: false, subagentOnly: false, outside: false, binary: null };
      files.push(file);
      hunk = null;
      oldPath = null;
      const names = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
      if (names !== null) file.path = joinPath(top, unquote(names[2] as string));
      continue;
    }
    if (file === null) continue;
    if (hunk === null) {
      if (line.startsWith('new file mode')) file.created = true;
      else if (line.startsWith('deleted file mode')) file.deleted = true;
      else if (line.startsWith('--- ')) oldPath = line.slice(4) === '/dev/null' ? null : headerName(line.slice(4)).replace(/^a\//, '');
      else if (line.startsWith('+++ ')) {
        const name = line.slice(4);
        file.path = joinPath(top, name === '/dev/null' ? (oldPath ?? '') : headerName(name).replace(/^b\//, ''));
      } else if (line.startsWith('Binary files ')) file.binary = { oldSize: 0, newSize: 0 };
    }
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (head !== null) {
      hunk = { oldStart: Number(head[1]), oldLines: Number(head[2] ?? 1), newStart: Number(head[3]), newLines: Number(head[4] ?? 1), lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (hunk !== null && /^[-+ \\]/.test(line)) hunk.lines.push(keepReturns ? line : line.replace(/\r$/, ''));
  }
  for (const item of files) {
    const lines = item.hunks.flatMap((part) => part.lines);
    item.added = lines.filter((line) => line.startsWith('+')).length;
    item.removed = lines.filter((line) => line.startsWith('-')).length;
  }
  return files;
}
