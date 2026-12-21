import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { compareTextLoose, parseGitDiff, type GitBlob, type GitReadKind, type z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { repoPathProblem, saveTargetProblem, type BlobRef, type ChangedFile, type CommitDetails, type DiffSpec, type FileDiff, type GitPart, type RefLabel, type TreeEntry } from '../shared.ts';

export type CommitPart = GitPart<never, 'commitDetails' | 'changedFiles' | 'fileDiff' | 'tree' | 'fileText' | 'saveFile'>;

type Changed = z.infer<typeof ChangedFile>;
type Spec = z.infer<typeof DiffSpec>;
type Blob = z.infer<typeof BlobRef>;
type Label = z.infer<typeof RefLabel>;
type Diff = z.infer<typeof FileDiff>;
type Entry = z.infer<typeof TreeEntry>;

export const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const diffCut = 4 * 1024 * 1024;
export const largeText = 2 * 1024 * 1024;
const detailFiles = 1000;
const zeroId = /^0+$/;
const imageTypes = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tga', 'ico']);

const languages: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  cs: 'csharp', json: 'json', md: 'markdown', py: 'python', css: 'css', uss: 'css', scss: 'scss', html: 'xml', xml: 'xml', uxml: 'xml', csproj: 'xml', svg: 'xml',
  yaml: 'yaml', yml: 'yaml', unity: 'yaml', prefab: 'yaml', meta: 'yaml', asset: 'yaml', mat: 'yaml', anim: 'yaml', controller: 'yaml',
  sh: 'bash', bash: 'bash', ps1: 'powershell', bat: 'dos', cmd: 'dos', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', shader: 'cpp', hlsl: 'cpp', cginc: 'cpp', compute: 'cpp',
  java: 'java', go: 'go', rs: 'rust', sql: 'sql', ini: 'ini', toml: 'ini', cfg: 'ini', lua: 'lua', rb: 'ruby', php: 'php', kt: 'kotlin', swift: 'swift', diff: 'diff', patch: 'diff',
};

const extensionOf = (file: string): string => path.posix.extname(file.replaceAll('\\', '/')).slice(1).toLowerCase();

export const languageOf = (file: string): string | null => languages[extensionOf(file)] ?? null;

export const isImage = (file: string): boolean => imageTypes.has(extensionOf(file));

export function parseLfsPointer(text: string): { oid: string; size: number } | null {
  if (text.length > 1024 || !/^version https:\/\/(git-lfs\.github\.com|hawser\.github\.com)\/spec\/v1\r?\n/.test(text)) return null;
  const oid = /^oid sha256:([0-9a-f]{64})\r?$/m.exec(text)?.[1];
  const size = /^size (\d+)\r?$/m.exec(text)?.[1];
  return oid === undefined || size === undefined ? null : { oid, size: Number(size) };
}

export function parseRaw(output: string, untracked = ''): Changed[] {
  const parts = output.split('\0');
  const files: Changed[] = [];
  for (let at = 0; at < parts.length; ) {
    const head = parts[at++] ?? '';
    const match = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([ACDMRTUX])\d*$/.exec(head);
    if (match === null) continue;
    const [, from, to, letter] = match as unknown as [string, string, string, string];
    const twoPaths = letter === 'R' || letter === 'C';
    const first = parts[at++] ?? '';
    const second = twoPaths ? (parts[at++] ?? '') : null;
    files.push({
      path: second ?? first,
      oldPath: twoPaths ? first : null,
      status: letter === 'X' ? 'M' : (letter as Changed['status']),
      submodule: from === '160000' || to === '160000',
      mode: from !== to && from !== '000000' && to !== '000000' ? [from, to] : null,
    });
  }
  for (const name of untracked.split('\0')) if (name !== '') files.push({ path: name, oldPath: null, status: '?', submodule: false, mode: null });
  return files;
}

const base85 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';
const base85Value = new Map([...base85].map((char, index) => [char, index]));

function decodeBase85Line(line: string): Buffer {
  const first = line.charCodeAt(0);
  const length = first <= 90 ? first - 64 : first - 96 + 26;
  const out = Buffer.alloc(Math.ceil(length / 4) * 4);
  for (let at = 1, to = 0; at < line.length; at += 5, to += 4) {
    let value = 0;
    for (let index = 0; index < 5; index++) value = value * 85 + (base85Value.get(line[at + index] ?? '0') ?? 0);
    out.writeUInt32BE(value >>> 0, to);
  }
  return out.subarray(0, length);
}

export function patchBytes(output: string): Buffer | null {
  const lines = output.split('\n');
  const binary = lines.indexOf('GIT binary patch');
  if (binary !== -1) {
    const literal = /^literal (\d+)$/.exec(lines[binary + 1] ?? '');
    if (literal === null) return null;
    const chunks: Buffer[] = [];
    for (let at = binary + 2; at < lines.length && lines[at] !== ''; at++) chunks.push(decodeBase85Line(lines[at] as string));
    const bytes = inflateSync(Buffer.concat(chunks));
    return bytes.length === Number(literal[1]) ? bytes : null;
  }
  if (!lines.some((line) => line.startsWith('diff --git '))) return null;
  const hunk = lines.findIndex((line) => line.startsWith('@@ '));
  if (hunk === -1) return Buffer.alloc(0);
  let text = '';
  for (const line of lines.slice(hunk + 1)) {
    if (line.startsWith('+')) text += `${line.slice(1)}\n`;
    else if (line.startsWith('\\')) text = text.slice(0, -1);
  }
  return Buffer.from(text, 'utf8');
}

function zone(stamp: string): string {
  const raw = stamp.trim().split(' ').at(-1) ?? '';
  return /^[+-]\d{4}$/.test(raw) ? `${raw.slice(0, 3)}:${raw.slice(3)}` : raw;
}

export function parseDecorations(text: string): Label[] {
  const labels: Label[] = [];
  for (const item of text.split(', ').map((part) => part.trim()).filter((part) => part !== '')) {
    if (item === 'HEAD') labels.push({ kind: 'head', name: 'HEAD', current: true });
    else if (item.startsWith('HEAD -> ')) labels.push({ kind: 'branch', name: item.slice('HEAD -> refs/heads/'.length), current: true });
    else if (item.startsWith('tag: ')) labels.push({ kind: 'tag', name: item.slice('tag: refs/tags/'.length), current: false });
    else if (item.startsWith('refs/heads/')) labels.push({ kind: 'branch', name: item.slice('refs/heads/'.length), current: false });
    else if (item.startsWith('refs/remotes/') && !item.endsWith('/HEAD')) labels.push({ kind: 'remote', name: item.slice('refs/remotes/'.length), current: false });
    else if (item === 'refs/stash') labels.push({ kind: 'stash', name: 'stash', current: false });
  }
  return labels;
}

const textOf = (bytes: Buffer): { text: string | null; binary: boolean } => (bytes.subarray(0, 8000).includes(0) ? { text: null, binary: true } : { text: bytes.toString('utf8'), binary: false });

function revArg(rev: string): string {
  if (rev.startsWith('-') || rev.trim() === '') throw new Error(`"${rev}" is not a commit.`);
  return rev;
}

function repoPath(file: string): string {
  const clean = file.replaceAll('\\', '/');
  if (repoPathProblem(clean) !== null) throw new Error(`"${file}" is not a path in the Repo.`);
  return clean;
}

const literal = (file: string): string => `:(literal)${repoPath(file)}`;

const objectName = (rev: string, file: string): string => (rev === ':' ? `:${repoPath(file)}` : `${revArg(rev)}:${repoPath(file)}`);

type Section = { header: string[]; body: string };

function sectionOf(output: string, file: string): Section | null {
  const sections = output.split(/^(?=diff --git )/m).filter((part) => part.startsWith('diff --git '));
  const chosen = sections.find((part) => parseGitDiff(part, '')[0]?.path === file) ?? sections[0];
  if (chosen === undefined) return null;
  const lines = chosen.split('\n');
  const end = lines.findIndex((line) => line.startsWith('@@ ') || line.startsWith('Binary files ') || line === 'GIT binary patch');
  return { header: lines.slice(1, end === -1 ? undefined : end), body: chosen };
}

export function createCommit(git: GitServer): CommitPart {
  const folderOf = (repo: string): string => git.repos.pathOf(repo) ?? repo;
  const lists = new Map<string, Changed[]>();
  const commonDirs = new Map<string, Promise<string>>();

  async function read(repo: string, args: string[], kind: GitReadKind, extra: { input?: string; cutAt?: number; key?: string } = {}) {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user', ...extra });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    return result;
  }

  async function tryRead(repo: string, args: string[], kind: GitReadKind, extra: { input?: string; cutAt?: number } = {}): Promise<string | null> {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user', ...extra });
    return result.ok ? result.stdout : null;
  }

  function commonDir(repo: string): Promise<string> {
    const known = commonDirs.get(repo);
    if (known !== undefined) return known;
    const found = read(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'meta').then((result) => path.resolve(result.stdout.trim()));
    commonDirs.set(repo, found);
    found.catch(() => commonDirs.delete(repo));
    return found;
  }

  async function lfsFile(repo: string, oid: string): Promise<string> {
    return path.join(await commonDir(repo), 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4), oid);
  }

  const blobUrl = (repo: string, blob: { rev: string; path: string } | { lfs: string } | { file: string }): string => git.api.core.repos.blobUrl({ folder: folderOf(repo), ...blob } as GitBlob);

  async function lfsBlob(repo: string, pointer: { oid: string; size: number }): Promise<Blob> {
    const here = fs.existsSync(await lfsFile(repo, pointer.oid));
    return { url: blobUrl(repo, { lfs: pointer.oid }), size: pointer.size, lfs: { oid: pointer.oid, size: pointer.size, here } };
  }

  const rawArgs = ['-z', '--raw', '--no-abbrev', '-M'];

  async function listFiles(repo: string, spec: Spec): Promise<Changed[]> {
    const fixed = spec.kind === 'commit' || spec.kind === 'stash' || spec.kind === 'range';
    const cacheKey = `${repo}|${JSON.stringify(spec)}`;
    const cached = fixed ? lists.get(cacheKey) : undefined;
    if (cached !== undefined) return cached;
    let files: Changed[];
    if (spec.kind === 'commit' || spec.kind === 'stash') {
      const sha = revArg(spec.sha);
      const out = await read(repo, ['diff-tree', '-r', ...rawArgs, '--root', '--diff-merges=first-parent', '--no-commit-id', sha], 'diff');
      files = parseRaw(out.stdout);
      if (spec.kind === 'stash') {
        const untracked = await tryRead(repo, ['diff-tree', '-r', ...rawArgs, '--root', '--no-commit-id', `${sha}^3`], 'diff');
        if (untracked !== null) files = [...files, ...parseRaw(untracked).filter((file) => !files.some((known) => known.path === file.path))];
      }
    } else if (spec.kind === 'range') {
      files = parseRaw((await read(repo, ['diff', ...rawArgs, revArg(spec.from), revArg(spec.to)], 'diff')).stdout);
    } else if (spec.kind === 'index') {
      files = parseRaw((await read(repo, ['diff', '--cached', ...rawArgs], 'diff')).stdout);
    } else {
      const tracked = await read(repo, ['diff', ...rawArgs, ...(spec.kind === 'commit-to-worktree' ? [revArg(spec.sha)] : [])], 'diff');
      const untracked = await read(repo, ['ls-files', '-z', '--others', '--exclude-standard'], 'status');
      files = parseRaw(tracked.stdout, untracked.stdout);
    }
    if (fixed) {
      lists.set(cacheKey, files);
      if (lists.size > 6) lists.delete(lists.keys().next().value as string);
    }
    return files;
  }

  function sides(spec: Spec): { old: string | null; now: string | 'file' } {
    if (spec.kind === 'commit' || spec.kind === 'stash') return { old: `${spec.sha}^`, now: spec.sha };
    if (spec.kind === 'range') return { old: spec.from, now: spec.to };
    if (spec.kind === 'index') return { old: 'HEAD', now: ':' };
    if (spec.kind === 'worktree') return { old: ':', now: 'file' };
    return { old: spec.sha, now: 'file' };
  }

  async function sizesOf(repo: string, ids: string[]): Promise<Map<string, number>> {
    const wanted = ids.filter((id) => !zeroId.test(id));
    if (wanted.length === 0) return new Map();
    const out = await read(repo, ['cat-file', '--batch-check'], 'meta', { input: `${wanted.join('\n')}\n` });
    return new Map(out.stdout.split('\n').flatMap((line) => {
      const [id, type, size] = line.split(' ');
      return id !== undefined && type === 'blob' && size !== undefined ? [[id, Number(size)] as const] : [];
    }));
  }

  async function pointerOf(repo: string, id: string, size: number | undefined): Promise<{ oid: string; size: number } | null> {
    if (size === undefined || size > 1024 || zeroId.test(id)) return null;
    const out = await tryRead(repo, ['cat-file', 'blob', id], 'blob');
    return out === null ? null : parseLfsPointer(out);
  }

  async function untrackedDiff(repo: string, file: string): Promise<Diff> {
    const full = path.join(folderOf(repo), ...repoPath(file).split('/'));
    const stat = await fs.promises.stat(full);
    const blob: Blob = { url: blobUrl(repo, { file }), size: stat.size, lfs: null };
    const base = { added: 0, removed: 0, cut: false, old: null, new: blob, mode: null, language: languageOf(file), stamp: `untracked:${stat.mtimeMs}:${stat.size}` };
    if (isImage(file)) return { ...base, kind: 'image', hunks: [] };
    const handle = await fs.promises.open(full, 'r');
    const bytes = Buffer.alloc(Math.min(stat.size, diffCut));
    await handle.read(bytes, 0, bytes.length, 0).finally(() => handle.close());
    const { text } = textOf(bytes);
    if (text === null) return { ...base, kind: 'binary', hunks: [] };
    const lines = text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const hunks = lines.length === 0 ? [] : [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, lines: lines.map((line) => `+${line.replace(/\r$/, '')}`) }];
    return { ...base, kind: 'text', hunks, added: lines.length, cut: stat.size > diffCut };
  }

  async function fileDiff(input: { repo: string; spec: Spec; path: string; oldPath?: string | undefined; context: number; ignoreWhitespace: boolean; entire: boolean }): Promise<Diff> {
    const { repo, spec, path: file, oldPath } = input;
    const options = ['--no-color', '--no-ext-diff', '--no-textconv', '--full-index', '-M', `-U${input.entire ? 100_000_000 : input.context}`, ...(input.ignoreWhitespace ? ['-w'] : [])];
    const pathspecs = ['--', ...(oldPath !== undefined && oldPath !== file ? [literal(oldPath)] : []), literal(file)];
    const command =
      spec.kind === 'commit' || spec.kind === 'stash'
        ? ['diff-tree', '-p', '--root', '--diff-merges=first-parent', '--no-commit-id', revArg(spec.sha)]
        : spec.kind === 'range'
          ? ['diff', revArg(spec.from), revArg(spec.to)]
          : spec.kind === 'index'
            ? ['diff', '--cached']
            : spec.kind === 'worktree'
              ? ['diff']
              : ['diff', revArg(spec.sha)];
    let result = await read(repo, [...command, ...options, ...pathspecs], 'diff', { cutAt: diffCut });
    let side = sides(spec);
    if (result.stdout === '' && spec.kind === 'stash') {
      const untracked = await tryRead(repo, ['diff', emptyTree, `${revArg(spec.sha)}^3`, ...options, ...pathspecs], 'diff', { cutAt: diffCut });
      if (untracked !== null && untracked !== '') {
        result = { ok: true, stdout: untracked, cut: false };
        side = { old: null, now: `${spec.sha}^3` };
      }
    }
    if (result.stdout === '' && (spec.kind === 'worktree' || spec.kind === 'commit-to-worktree')) return untrackedDiff(repo, file);
    const section = sectionOf(result.stdout, file);
    const parsed = section === null ? undefined : parseGitDiff(section.body, '')[0];
    const header = section?.header ?? [];
    const index = header.map((line) => /^index ([0-9a-f]+)\.\.([0-9a-f]+)/.exec(line)).find((match) => match !== null);
    const [oldId, newId] = [index?.[1] ?? '', index?.[2] ?? ''];
    const created = header.some((line) => line.startsWith('new file mode'));
    const deleted = header.some((line) => line.startsWith('deleted file mode'));
    const oldMode = header.find((line) => line.startsWith('old mode '))?.slice('old mode '.length);
    const newMode = header.find((line) => line.startsWith('new mode '))?.slice('new mode '.length);
    const hunks = parsed?.hunks ?? [];
    const binary = section !== null && section.body.split('\n').some((line) => line.startsWith('Binary files '));
    const submodule = header.some((line) => line.includes('160000')) || hunks.some((hunk) => hunk.lines.some((line) => /^[+-]Subproject commit /.test(line)));
    const oldFile = oldPath ?? file;
    const diff: Diff = {
      kind: 'text',
      hunks,
      added: parsed?.added ?? 0,
      removed: parsed?.removed ?? 0,
      cut: result.cut,
      old: null,
      new: null,
      mode: oldMode !== undefined && newMode !== undefined ? [oldMode, newMode] : null,
      language: languageOf(file),
      stamp: `${oldId}..${newId}`,
    };
    if (submodule) return { ...diff, kind: 'submodule' };
    const oldText = hunks.flatMap((hunk) => hunk.lines.filter((line) => !line.startsWith('+')).map((line) => line.slice(1))).join('\n');
    const newText = hunks.flatMap((hunk) => hunk.lines.filter((line) => !line.startsWith('-')).map((line) => line.slice(1))).join('\n');
    let oldPointer = created || binary ? null : parseLfsPointer(`${oldText}\n`);
    let newPointer = deleted || binary ? null : parseLfsPointer(`${newText}\n`);
    if (!binary && oldPointer === null && newPointer === null) return diff;
    const sizes = await sizesOf(repo, [oldId, newId]);
    if (binary) {
      oldPointer = created ? null : await pointerOf(repo, oldId, sizes.get(oldId));
      newPointer = deleted ? null : await pointerOf(repo, newId, sizes.get(newId));
    }
    const fileSize = async (): Promise<number> => (await fs.promises.stat(path.join(folderOf(repo), ...repoPath(file).split('/'))).catch(() => null))?.size ?? 0;
    const gitBlob = async (rev: string | null, name: string, id: string, pointer: { oid: string; size: number } | null): Promise<Blob | null> => {
      if (rev === null) return null;
      if (pointer !== null) return lfsBlob(repo, pointer);
      if (rev === 'file') return { url: blobUrl(repo, { file: name }), size: await fileSize(), lfs: null };
      return { url: blobUrl(repo, { rev, path: name }), size: sizes.get(id) ?? 0, lfs: null };
    };
    const oldBlob = created ? null : await gitBlob(side.old, oldFile, oldId, oldPointer);
    const newBlob = deleted ? null : await gitBlob(side.now, file, newId, newPointer);
    const lfs = oldPointer !== null || newPointer !== null;
    const shown = [oldBlob, newBlob].filter((blob) => blob !== null);
    const image = isImage(file) && shown.every((blob) => blob.lfs === null || blob.lfs.here);
    return { ...diff, kind: image ? 'image' : lfs ? 'lfs' : 'binary', hunks: lfs || binary ? [] : diff.hunks, added: lfs || binary ? 0 : diff.added, removed: lfs || binary ? 0 : diff.removed, old: oldBlob, new: newBlob };
  }

  async function commitDetails({ repo, sha }: { repo: string; sha: string }): Promise<z.input<typeof CommitDetails>> {
    const format = ['%H', '%P', '%aN', '%aE', '%at', '%ai', '%cN', '%cE', '%ct', '%ci', '%D', '%s', '%b'].join('%x00');
    const out = await read(repo, ['show', '-s', '--decorate=full', `--format=${format}`, revArg(sha)], 'log', { key: `details:${sha}` });
    const [id = '', parentText = '', authorName = '', authorEmail = '', authorTime = '0', authorStamp = '', committerName = '', committerEmail = '', committerTime = '0', committerStamp = '', decorations = '', subject = '', ...body] = out.stdout.split('\0');
    const parentIds = parentText.split(' ').filter((item) => item !== '');
    const subjects = new Map<string, string>();
    if (parentIds.length > 0) {
      const parents = await read(repo, ['log', '--no-walk=unsorted', '--format=%H%x00%s', ...parentIds], 'log');
      for (const line of parents.stdout.split('\n')) {
        const [parent, text] = line.split('\0');
        if (parent !== undefined && text !== undefined) subjects.set(parent, text);
      }
    }
    const author = { name: authorName, email: authorEmail, time: Number(authorTime) * 1000, zone: zone(authorStamp) };
    const committer = { name: committerName, email: committerEmail, time: Number(committerTime) * 1000, zone: zone(committerStamp) };
    const same = committer.name === author.name && committer.email === author.email && committer.time === author.time;
    const files = await listFiles(repo, { kind: 'commit', sha: id });
    return {
      sha: id,
      parents: parentIds.map((parent) => ({ sha: parent, subject: subjects.get(parent) ?? '' })),
      author,
      committer: same ? null : committer,
      subject,
      body: body.join('\0').replace(/\s+$/, ''),
      refs: parseDecorations(decorations),
      files: files.slice(0, detailFiles),
      moreFiles: Math.max(0, files.length - detailFiles),
      web: null,
    };
  }

  async function tree({ repo, rev, path: folder }: { repo: string; rev: string; path: string }): Promise<{ entries: Entry[] }> {
    const target = folder === '' ? revArg(rev) : objectName(rev, folder);
    const out = await read(repo, ['ls-tree', '-z', '-l', target], 'refs');
    const entries: Entry[] = out.stdout.split('\0').flatMap((line) => {
      const match = /^\d{6} (blob|tree|commit) [0-9a-f]+ +(\S+)\t(.*)$/s.exec(line);
      if (match === null) return [];
      const [, type, size, name] = match as unknown as [string, Entry['type'], string, string];
      return [{ name, path: folder === '' ? name : `${folder}/${name}`, type, size: size === '-' ? null : Number(size), lfs: false }];
    });
    const blobs = entries.filter((entry) => entry.type === 'blob' && (entry.size ?? 0) <= 1024);
    if (blobs.length > 0) {
      const attributes = await tryRead(repo, ['check-attr', '-z', `--source=${revArg(rev)}`, 'filter', '--stdin'], 'meta', { input: `${blobs.map((entry) => entry.path).join('\0')}\0` });
      const parts = (attributes ?? '').split('\0');
      const lfs = new Set<string>();
      for (let at = 0; at + 2 < parts.length; at += 3) if (parts[at + 2] === 'lfs') lfs.add(parts[at] as string);
      for (const entry of entries) entry.lfs = lfs.has(entry.path);
    }
    entries.sort((a, b) => Number(b.type === 'tree') - Number(a.type === 'tree') || compareTextLoose(a.name, b.name));
    return { entries };
  }

  async function fileText({ repo, rev, path: file, force }: { repo: string; rev: string; path: string; force: boolean }) {
    const name = objectName(rev, file);
    const size = Number((await read(repo, ['cat-file', '-s', name], 'meta')).stdout.trim());
    const language = languageOf(file);
    const plain: Blob = { url: blobUrl(repo, { rev, path: file }), size, lfs: null };
    const small = size <= 1024 ? (await read(repo, ['cat-file', 'blob', name], 'blob')).stdout : null;
    const pointer = small === null ? null : parseLfsPointer(small);
    if (pointer !== null) {
      const blob = await lfsBlob(repo, pointer);
      const large = pointer.size > largeText && !force;
      if (!(blob.lfs?.here ?? false) || large) return { text: null, size: pointer.size, binary: false, large, blob, language };
      const bytes = await fs.promises.readFile(await lfsFile(repo, pointer.oid));
      return { ...textOf(bytes), size: pointer.size, large: false, blob, language };
    }
    if (size > largeText && !force) return { text: null, size, binary: false, large: true, blob: plain, language };
    const text = small ?? (await read(repo, ['cat-file', 'blob', name], 'blob', { cutAt: 64 * 1024 * 1024 })).stdout;
    const binary = text.slice(0, 8000).includes('\0');
    return { text: binary ? null : text, size, binary, large: false, blob: plain, language };
  }

  async function bytesOf(repo: string, rev: string, file: string): Promise<Buffer> {
    const name = objectName(rev, file);
    const size = Number((await read(repo, ['cat-file', '-s', name], 'meta')).stdout.trim());
    const pointer = size <= 1024 ? parseLfsPointer((await read(repo, ['cat-file', 'blob', name], 'blob')).stdout) : null;
    if (pointer !== null) {
      const object = await lfsFile(repo, pointer.oid);
      if (!fs.existsSync(object)) throw new Error('The Git LFS object of this file is not on this PC.');
      return fs.promises.readFile(object);
    }
    const args = rev === ':' ? ['diff', '--cached', emptyTree] : ['diff', emptyTree, revArg(rev)];
    const out = await read(repo, [...args, '--binary', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--', literal(file)], 'blob', { cutAt: 2 * size + 64 * 1024 });
    if (out.cut) throw new Error(`${file} is too large to save.`);
    const bytes = patchBytes(out.stdout);
    if (bytes === null) throw new Error(`git gave no content for ${file}.`);
    return bytes;
  }

  async function saveFile({ repo, rev, path: file, to }: { repo: string; rev: string; path: string; to: string | null }) {
    try {
      const refused = to === null ? null : saveTargetProblem(to);
      if (refused !== null) return { path: null, error: refused };
      const bytes = await bytesOf(repo, rev, file);
      const target = to ?? path.join(os.tmpdir(), 'harness-git-versions', rev === ':' ? 'index' : revArg(rev).replace(/[^\w.-]/g, '_').slice(0, 40), path.posix.basename(repoPath(file)));
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(target, bytes);
      return { path: target, error: null };
    } catch (error) {
      return { path: null, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    data: {},
    actions: {
      commitDetails,
      changedFiles: async ({ repo, spec, from, count }) => {
        const files = await listFiles(repo, spec);
        return { files: files.slice(from, from + count), total: files.length };
      },
      fileDiff,
      tree,
      fileText,
      saveFile,
    },
  };
}
