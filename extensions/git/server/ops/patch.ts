import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { GitReadKind, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { repoPathProblem, s3Titles, saveTargetProblem, type DiffSpec, type GitPart, type PatchCheck } from '../../shared.ts';

export type PatchPart = GitPart<never, 'patchSave' | 'patchText' | 'patchCheck' | 'patchApply' | 'fileReset'>;

type Spec = z.infer<typeof DiffSpec>;
type Source = { repo: string; spec: Spec; paths: string[] | null } | { repo: string; shas: string[] };
type Input = { repo: string; text: string } | { repo: string; file: string };
type Check = z.infer<typeof PatchCheck>;

const largestFile = 50 * 1024 * 1024;
const base85 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';

function revArg(rev: string): string {
  if (rev.trim() === '' || rev.startsWith('-')) throw new Error(`"${rev}" is not a commit.`);
  return rev;
}

function repoPath(file: string): string {
  const clean = file.replaceAll('\\', '/');
  if (repoPathProblem(clean) !== null) throw new Error(`"${file}" is not a path in the Repo.`);
  return clean;
}

const pathspec = (paths: readonly string[] | null): string[] => (paths === null ? [] : ['--', ...paths.map((file) => `:(literal)${repoPath(file)}`)]);

function base85Line(bytes: Buffer): string {
  const length = bytes.length;
  let line = length <= 26 ? String.fromCharCode(64 + length) : String.fromCharCode(96 + length - 26);
  for (let at = 0; at < length; at += 4) {
    let value = 0;
    for (let index = 0; index < 4; index++) value = value * 256 + (bytes[at + index] ?? 0);
    let group = '';
    for (let index = 0; index < 5; index++) {
      group = base85[value % 85] + group;
      value = Math.floor(value / 85);
    }
    line += group;
  }
  return line;
}

export function newFilePatch(file: string, bytes: Buffer): string {
  const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  const head = `diff --git a/${file} b/${file}\nnew file mode 100644\nindex ${'0'.repeat(40)}..${id}\n`;
  if (bytes.length === 0) return head;
  if (bytes.subarray(0, 8000).includes(0) || !isUtf8(bytes)) {
    const packed = deflateSync(bytes);
    const lines: string[] = [];
    for (let at = 0; at < packed.length; at += 52) lines.push(base85Line(packed.subarray(at, at + 52)));
    return `${head}GIT binary patch\nliteral ${bytes.length}\n${lines.join('\n')}\n\nliteral 0\nHcmV?d00001\n\n`;
  }
  const text = bytes.toString('utf8');
  const lines = text.split('\n');
  const ended = lines.at(-1) === '';
  if (ended) lines.pop();
  const body = lines.map((line) => `+${line}`).join('\n');
  return `${head}--- /dev/null\n+++ b/${file}\n@@ -0,0 +1${lines.length === 1 ? '' : `,${lines.length}`} @@\n${body}\n${ended ? '' : '\\ No newline at end of file\n'}`;
}

export function parseNumstat(output: string): Array<{ path: string; added: number; removed: number }> {
  const parts = output.split('\0');
  const files: Array<{ path: string; added: number; removed: number }> = [];
  for (let at = 0; at < parts.length; at++) {
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(parts[at] ?? '');
    if (match === null) continue;
    const [, added = '-', removed = '-', named = ''] = match;
    let file = named;
    if (file === '') {
      at += 2;
      file = parts[at] ?? '';
    }
    files.push({ path: file, added: added === '-' ? 0 : Number(added), removed: removed === '-' ? 0 : Number(removed) });
  }
  return files;
}

export const commitCount = (text: string): number => text.match(/^From [0-9a-f]{40} /gm)?.length ?? 0;

export function createPatch(git: GitServer): PatchPart {
  const { core } = git.api;

  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function tryRead(repo: string, args: string[], kind: GitReadKind, input?: string) {
    return core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user', ...(input === undefined ? {} : { input }) });
  }

  async function read(repo: string, args: string[], kind: GitReadKind, input?: string): Promise<string> {
    const result = await tryRead(repo, args, kind, input);
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    if (result.cut) throw new Error('The patch is larger than 4 MB. Use Save as patch.');
    return result.stdout;
  }

  async function sourceOf(source: Source): Promise<{ args: string[]; format: boolean; untracked: string[] }> {
    if ('shas' in source) {
      const given = source.shas.map(revArg);
      if (given.length === 1) return { args: ['format-patch', '-1', given[0] as string], format: true, untracked: [] };
      const shas = (await read(source.repo, ['rev-list', '--no-walk=sorted', ...given], 'log')).split('\n').filter((sha) => sha !== '');
      const oldest = shas.at(-1) ?? (given[0] as string);
      const newest = shas[0] ?? (given.at(-1) as string);
      const root = !(await tryRead(source.repo, ['rev-parse', '--verify', '--quiet', `${oldest}^`], 'meta')).ok;
      return { args: ['format-patch', ...(root ? ['--root', newest] : [`${oldest}^..${newest}`])], format: true, untracked: [] };
    }
    const { spec, paths } = source;
    const files = pathspec(paths);
    const diff = ['diff', '--binary', '--no-color', '--no-ext-diff', '--no-textconv'];
    if (spec.kind === 'commit') return { args: ['format-patch', '-1', revArg(spec.sha), ...files], format: true, untracked: [] };
    if (spec.kind === 'stash') return { args: paths === null ? ['stash', 'show', '-p', '--binary', '--include-untracked', revArg(spec.sha)] : [...diff, `${revArg(spec.sha)}^`, spec.sha, ...files], format: false, untracked: [] };
    if (spec.kind === 'range') return { args: [...diff, revArg(spec.from), revArg(spec.to), ...files], format: false, untracked: [] };
    if (spec.kind === 'index') return { args: [...diff, '--cached', ...files], format: false, untracked: [] };
    const untracked = (await read(source.repo, ['ls-files', '-z', '--others', '--exclude-standard', ...files], 'status')).split('\0').filter((file) => file !== '');
    return { args: [...diff, ...(spec.kind === 'commit-to-worktree' ? [revArg(spec.sha)] : []), ...files], format: false, untracked };
  }

  async function untrackedText(repo: string, files: readonly string[]): Promise<string> {
    const top = folderOf(repo);
    const parts: string[] = [];
    for (const file of files) {
      const full = path.join(top, ...repoPath(file).split('/'));
      const stat = await fs.promises.stat(full);
      if (stat.size > largestFile) throw new Error(`${file} is larger than 50 MB.`);
      parts.push(newFilePatch(file, await fs.promises.readFile(full)));
    }
    return parts.join('');
  }

  function inputArgs(input: Input): { file: string; text: string | undefined } {
    if ('file' in input) {
      if (!path.isAbsolute(input.file)) throw new Error('The patch file must be a full path.');
      return { file: input.file, text: undefined };
    }
    return { file: '{input}', text: input.text };
  }

  async function check(input: Input): Promise<Check> {
    const { repo } = input;
    const { file, text } = inputArgs(input);
    const source = text === undefined ? [file] : [];
    if (text === undefined && (await fs.promises.stat(file)).size > largestFile) return { files: [], applies: false, commits: 0, error: 'The patch file is larger than 50 MB.' };
    const commits = commitCount(text ?? (await fs.promises.readFile(file, 'utf8')));
    const stat = await tryRead(repo, ['apply', '--numstat', '-z', ...source], 'diff', text);
    if (!stat.ok) return { files: [], applies: false, commits, error: stat.stderr.trim() || 'This is not a patch.' };
    const files = parseNumstat(stat.stdout);
    if (files.length === 0) return { files, applies: false, commits, error: 'The patch has no changes.' };
    const fits = await tryRead(repo, ['apply', '--check', ...source], 'diff', text);
    return { files, applies: fits.ok, commits, error: fits.ok ? null : fits.stderr.trim() || 'The patch does not apply.' };
  }

  return {
    data: {},
    actions: {
      patchText: async (source) => {
        const { args, format, untracked } = await sourceOf(source);
        const text = await read(source.repo, [...args, ...(format ? ['--stdout'] : [])], 'diff');
        return { text: text + (await untrackedText(source.repo, untracked)) };
      },
      patchSave: async ({ to, ...source }) => {
        if (!path.isAbsolute(to)) return { error: 'The patch file must be a full path.' };
        const refused = saveTargetProblem(to);
        if (refused !== null) return { error: refused };
        const { args, untracked } = await sourceOf(source);
        const operation = await core.repos.run({ folder: folderOf(source.repo), kind: 'patchSave', title: s3Titles.patchSave, steps: [{ args: [...args, `--output=${to}`] }], network: false });
        if (operation.state !== 'done') return { error: operation.output.trim().split('\n').at(-1) || 'git could not save the patch.' };
        if (untracked.length > 0) await fs.promises.appendFile(to, await untrackedText(source.repo, untracked));
        return { error: null };
      },
      patchCheck: check,
      patchApply: async (input) => {
        const { file, text } = inputArgs(input);
        const args = input.mode === 'am' ? ['am', '--3way', '--keep-cr', file] : ['apply', ...(input.mode === 'index' ? ['--index'] : []), '--whitespace=nowarn', file];
        return git.queue.runOperation(input.repo, { kind: 'patchApply', title: s3Titles.patchApply, steps: [{ args, ...(text === undefined ? {} : { input: text }) }], network: false });
      },
      fileReset: async ({ repo, paths, rev }) => git.queue.runOperation(repo, { kind: 'fileReset', title: s3Titles.fileReset, steps: [{ args: ['restore', `--source=${revArg(rev)}`, '--worktree', ...pathspec(paths)] }], network: false }),
    },
  };
}
