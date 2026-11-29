import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { GitOperationStart, GitRead, GitReadResult, ProgramStart } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { buildResult, choiceOf, parseConflicts } from '../../ui/merger/parse.ts';
import { createConflict, parseStages, toolArgs, type ConflictPart } from './conflict.ts';

let root: string;
let repo: string;
let env: NodeJS.ProcessEnv;
let part: ConflictPart;
let tools: Array<{ name: string; program: string; args: string }> = [];
const started: GitOperationStart[] = [];

const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true });
const file = (name: string): string => path.join(repo, name);
const bom = String.fromCharCode(0xfeff);
const conflicted = (): string => git('diff', '--name-only', '--diff-filter=U').trim();

function read(request: GitRead): Promise<GitReadResult> {
  return new Promise((resolve) => {
    const child = execFile('git', request.args, { cwd: request.folder, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) =>
      resolve(error === null ? { ok: true, stdout, cut: false } : { ok: false, reason: 'failed', code: null, stderr }),
    );
    if (request.input !== undefined) child.stdin?.end(request.input);
  });
}

function run(start: GitOperationStart) {
  started.push(start);
  let output = '';
  let state: 'done' | 'failed' = 'done';
  for (const step of start.steps) {
    try {
      output += execFileSync('git', step.args, { cwd: start.folder, env, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    } catch (error) {
      output += String((error as { stderr?: string }).stderr ?? error);
      state = 'failed';
      break;
    }
  }
  return { operation: { state, output } };
}

function programStart(start: ProgramStart): Promise<{ error: string | null; code: number | null }> {
  return new Promise((resolve) => execFile(start.command, start.args, { cwd: start.cwd, windowsHide: true }, (error) => resolve({ error: null, code: error === null ? 0 : ((error as { code?: number }).code ?? 1) })));
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-conflict-')));
  repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  fs.mkdirSync(path.join(root, 'temp'));
  vi.stubEnv('TEMP', path.join(root, 'temp'));
  vi.stubEnv('TMP', path.join(root, 'temp'));
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const write = (texts: Record<string, string | Buffer | null>, message: string): void => {
    for (const [name, text] of Object.entries(texts)) {
      if (text === null) git('rm', '-q', '--', name);
      else {
        fs.writeFileSync(file(name), text);
        git('add', '--', name);
      }
    }
    git('commit', '-q', '-m', message);
  };
  const lines = (marks: string[]): string => ['a', marks[0], 'b', 'c', 'd', 'e', marks[1], 'f', 'g', 'h', 'i', marks[2]].map((line) => `${line}\r\n`).join('');
  git('init', '-q', '-b', 'main');
  write({ 'text.txt': lines(['1', '2', '3']), 'image.png': Buffer.from([0x89, 0x50, 0, 1, 2]), 'gone.txt': 'kept\n', 'other.txt': 'other\n', 'tail.txt': `${bom}a\r\nkeep\nbase` }, 'Base');
  git('checkout', '-q', '-b', 'topic');
  write({ 'text.txt': lines(['topic 1', 'topic 2', 'topic 3']), 'image.png': Buffer.from([0x89, 0x50, 0, 9, 9]), 'gone.txt': null, 'tail.txt': `${bom}a\r\nkeep\ntopic 1\r\ntopic 2` }, 'Topic');
  git('checkout', '-q', 'main');
  write({ 'text.txt': lines(['main 1', 'main 2', 'main 3']), 'image.png': Buffer.from([0x89, 0x50, 0, 7, 7]), 'gone.txt': 'changed on main\n', 'tail.txt': `${bom}a\r\nkeep\nmain` }, 'Main');
  expect(() => git('merge', '-q', 'topic')).toThrow();
  fs.writeFileSync(file('other.txt'), 'my own change\n');
  const repos = { read, blobUrl: (blob: object) => `/git-blob?${new URLSearchParams(blob as Record<string, string>).toString()}` };
  const server = {
    api: { core: { repos, programs: { start: programStart } }, settings: { get: () => tools } },
    repos: { pathOf: () => repo },
    queue: { runOperation: (_repo: string, start: Omit<GitOperationStart, 'folder'>) => run({ ...start, folder: repo }) },
    progress: { actions: { stateNames: () => ({ ours: 'main', theirs: 'topic', commit: null, done: 0 }) } },
  };
  part = createConflict(server as unknown as GitServer);
});

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('the stage parser and the argument splitter', () => {
  const sha = (char: string) => char.repeat(40);
  expect(parseStages(`100644 ${sha('a')} 1\tx y.txt\x00100755 ${sha('b')} 2\tx y.txt\0`)).toEqual({ base: { mode: '100644', sha: sha('a') }, ours: { mode: '100755', sha: sha('b') }, theirs: null });
  expect(parseStages('')).toEqual({ base: null, ours: null, theirs: null });
  expect(toolArgs('merge "${local}" "${remote}" "${base}" -o ${merged} --title="${name}" ""', { local: 'C:\\a b\\L.txt', remote: 'R', base: 'B', merged: 'M', name: 'n' })).toEqual(['merge', 'C:\\a b\\L.txt', 'R', 'B', '-o', 'M', '--title=n', '']);
});

test('the conflict of a CRLF text file reads its sides, its marks, and the branch names', async () => {
  const found = await part.actions.conflict({ repo, path: 'text.txt' });
  expect(found.kind).toBe('text');
  expect(found.crlf).toBe(true);
  expect(found.names).toEqual({ ours: 'main', theirs: 'topic' });
  expect(found.ours?.text).toContain('main 1\r\n');
  expect(found.theirs?.text).toContain('topic 3\r\n');
  expect(found.result?.match(/^<<<<<<< /gm)).toHaveLength(3);
  const image = await part.actions.conflict({ repo, path: 'image.png' });
  expect(image.kind).toBe('image');
  expect(image.ours?.blob?.url).toContain('rev=%3A2');
  expect(image.result).toBeNull();
  const gone = await part.actions.conflict({ repo, path: 'gone.txt' });
  expect(gone.theirs).toBeNull();
  expect(gone.ours?.text).toBe('changed on main\n');
  await expect(Promise.resolve(part.actions.conflict({ repo, path: 'other.txt' }))).rejects.toThrow('not in conflict');
});

test('a pick at the end of a file with no last line end, a BOM, and mixed line ends writes the side back byte for byte', async () => {
  const found = await part.actions.conflict({ repo, path: 'tail.txt' });
  const open = (text: string | null | undefined): boolean => text !== null && text !== undefined && text !== '' && !text.endsWith('\n');
  const parsed = parseConflicts(found.result ?? '', { ours: open(found.ours?.text), theirs: open(found.theirs?.text) });
  const conflict = parsed.conflicts[0];
  if (conflict === undefined) throw new Error('No conflict');
  expect(buildResult(parsed, [choiceOf(conflict, 'ours')], found.crlf ? '\r\n' : '\n')).toBe(`${bom}a\r\nkeep\nmain`);
  const theirs = buildResult(parsed, [choiceOf(conflict, 'theirs')], found.crlf ? '\r\n' : '\n');
  expect(theirs).toBe(`${bom}a\r\nkeep\ntopic 1\r\ntopic 2`);
  expect((await part.actions.conflictSave({ repo, path: 'tail.txt', text: theirs })).operation.state).toBe('done');
  expect(fs.readFileSync(file('tail.txt'))).toEqual(Buffer.from(`${bom}a\r\nkeep\ntopic 1\r\ntopic 2`, 'utf8'));
  expect(git('show', ':tail.txt')).toBe(`${bom}a\r\nkeep\ntopic 1\r\ntopic 2`);
});

test('Resolve writes the exact text with its line ends into only that file, and stages it; Reset to the conflict brings the marks back', async () => {
  const text = 'a\r\nmain 1\r\ntopic 1\r\nb\r\nc\r\ntyped\r\nd\r\ne\r\ntopic 3\r\n';
  const { operation } = await part.actions.conflictSave({ repo, path: 'text.txt', text });
  expect(operation.state).toBe('done');
  expect(fs.readFileSync(file('text.txt'), 'utf8')).toBe(text);
  expect(git('show', ':text.txt')).toBe(text);
  expect(fs.readFileSync(file('other.txt'), 'utf8')).toBe('my own change\n');
  expect(conflicted()).not.toContain('text.txt');
  await expect(Promise.resolve(part.actions.conflictSave({ repo, path: 'text.txt', text: 'x' }))).rejects.toThrow('not in conflict');
  const reset = await part.actions.conflictReset({ repo, path: 'text.txt' });
  expect(reset.operation.state).toBe('done');
  expect(conflicted()).toContain('text.txt');
  expect(fs.readFileSync(file('text.txt'), 'utf8').match(/^<<<<<<< /gm)).toHaveLength(3);
});

test('a pick takes one side of a binary file, and of a file that one side deleted', async () => {
  await part.actions.conflictPick({ repo, path: 'image.png', side: 'theirs' });
  expect([...fs.readFileSync(file('image.png'))]).toEqual([0x89, 0x50, 0, 9, 9]);
  await part.actions.conflictPick({ repo, path: 'gone.txt', side: 'theirs' });
  expect(fs.existsSync(file('gone.txt'))).toBe(false);
  expect(conflicted()).toBe('text.txt');
});

test('the external merge tool resolves the file only when it ends with 0 and leaves no marks', async () => {
  const script = (code: number, text: string) => `-e "require('fs').writeFileSync(process.argv[1], '${text}'); process.exit(${code})" "\${merged}"`;
  tools = [
    { name: 'Fails', program: process.execPath, args: script(1, 'half') },
    { name: 'Marks', program: process.execPath, args: script(0, '<<<<<<< a\\n=======\\n>>>>>>> b\\n') },
    { name: 'Works', program: process.execPath, args: script(0, 'merged\\n') },
  ];
  expect(await part.actions.mergeToolRun({ repo, path: 'text.txt', tool: 'Fails' })).toEqual({ code: 1, resolved: false, error: null });
  expect(await part.actions.mergeToolRun({ repo, path: 'text.txt', tool: 'Marks' })).toEqual({ code: 0, resolved: false, error: null });
  expect(conflicted()).toBe('text.txt');
  expect(await part.actions.mergeToolRun({ repo, path: 'text.txt', tool: 'Works' })).toEqual({ code: 0, resolved: true, error: null });
  expect(git('show', ':text.txt')).toBe('merged\n');
  expect(conflicted()).toBe('');
  expect(fs.readdirSync(path.join(root, 'temp'))).toEqual([]);
});
