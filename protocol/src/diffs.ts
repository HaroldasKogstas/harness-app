export type DiffHunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] };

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

export function parseGitDiff(output: string, top: string): FileChange[] {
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
      else if (line.startsWith('--- ')) oldPath = line.slice(4) === '/dev/null' ? null : unquote(line.slice(4)).replace(/^a\//, '');
      else if (line.startsWith('+++ ')) {
        const name = line.slice(4);
        file.path = joinPath(top, name === '/dev/null' ? (oldPath ?? '') : unquote(name).replace(/^b\//, ''));
      } else if (line.startsWith('Binary files ')) file.binary = { oldSize: 0, newSize: 0 };
    }
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (head !== null) {
      hunk = { oldStart: Number(head[1]), oldLines: Number(head[2] ?? 1), newStart: Number(head[3]), newLines: Number(head[4] ?? 1), lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (hunk !== null && (line.startsWith('+') || line.startsWith('-') || line.startsWith(' '))) hunk.lines.push(line.replace(/\r$/, ''));
  }
  for (const item of files) {
    const lines = item.hunks.flatMap((part) => part.lines);
    item.added = lines.filter((line) => line.startsWith('+')).length;
    item.removed = lines.filter((line) => line.startsWith('-')).length;
  }
  return files;
}
