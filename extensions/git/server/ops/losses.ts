import fs from 'node:fs';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { Losses, StepLosses } from '../../shared.ts';
import type { InProgress } from '../state.ts';
import { behindLinks, linksAt, type Link } from './links.ts';
import { parseMergeTree, textOf, type MergeTreeResult, type Reader } from './merge.ts';

type LossList = z.infer<typeof Losses>;
type MadeList = z.infer<typeof StepLosses>['made'];
type What = LossList['files'][number]['what'];

const shownFiles = 200;
const shownCommits = 10;
const askedPaths = 200;
const fileChanges = ['--raw', '--numstat', '-z', '--no-renames', '--ignore-submodules=dirty'];

export function parseChanges(output: string): Array<{ path: string; status: string }> {
  const parts = output.split('\0');
  const rows: Array<{ path: string; status: string }> = [];
  const counted = new Set<string>();
  for (let at = 0; at < parts.length; at++) {
    const part = parts[at] ?? '';
    if (part.startsWith(':')) rows.push({ status: part.split(' ')[4]?.[0] ?? '', path: parts[++at] ?? '' });
    else counted.add(part.split('\t').slice(2).join('\t'));
  }
  return rows.filter((row) => row.status !== 'M' || counted.has(row.path));
}

const whatOf = (status: string): What => (status === 'A' ? 'new' : status === 'D' ? 'deleted' : 'changed');

const rowsOf = async (reader: Reader, args: string[]) => {
  const result = await reader.read(args, 'diff');
  return result.ok ? parseChanges(result.stdout) : [];
};

export const listed = (found: ReadonlyMap<string, What>): LossList => {
  const files = [...found].map(([file, what]) => ({ path: file, what })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files: files.slice(0, shownFiles), total: files.length };
};

async function blocksOf({ folder, read }: Reader, to: string, hard: boolean): Promise<Map<string, boolean>> {
  const blocks = new Map<string, boolean>();
  const missing = await read(['diff-index', ...(hard ? [] : ['--cached']), '--raw', '-z', '--no-renames', '--diff-filter=D', to, '--'], 'diff');
  if (!missing.ok) return blocks;
  const parts = missing.stdout.split('\0');
  const folders = new Map<string, Promise<Map<string, boolean>>>();
  const inside = (dir: string): Promise<Map<string, boolean>> => {
    const known = folders.get(dir);
    if (known !== undefined) return known;
    const found = fs.promises.readdir(path.join(folder, dir), { withFileTypes: true }).then(
      (rows) => new Map(rows.map((row) => [row.name, row.isDirectory()])),
      () => new Map<string, boolean>(),
    );
    folders.set(dir, found);
    return found;
  };
  for (let at = 0; at + 1 < parts.length; at += 2) {
    if (parts[at]?.startsWith(':160000 ')) continue;
    const names = (parts[at + 1] ?? '').split('/');
    for (let depth = 1; depth <= names.length; depth++) {
      const isFolder = (await inside(names.slice(0, depth - 1).join('/'))).get(names[depth - 1] ?? '');
      if (isFolder === true && depth < names.length) continue;
      const block = names.slice(0, depth).join('/');
      if (isFolder !== undefined) blocks.set(block, blocks.get(block) === true || depth === names.length);
      break;
    }
  }
  return blocks;
}

export async function linksInTheWay(reader: Reader, to: string, hard: boolean): Promise<Link[]> {
  const blocks = await blocksOf(reader, to, hard);
  const found: Link[] = [];
  for (const link of await linksAt(reader.folder, [...blocks.keys()])) {
    const name = path.relative(reader.folder, link.path).replaceAll('\\', '/');
    if (blocks.get(name) === true || textOf(await reader.read(['ls-files', '--', `:(literal)${name}/`], 'status')) === '') found.push(link);
  }
  return found;
}

export async function untrackedInTheWay(reader: Reader, to: string): Promise<string[]> {
  const { folder, read } = reader;
  const asked = [...(await blocksOf(reader, to, false)).keys()];
  const found: string[] = [];
  for (let at = 0; at < asked.length; at += askedPaths) {
    const result = await read(['ls-files', '--others', '-z', '--', ...asked.slice(at, at + askedPaths).map((file) => `:(literal)${file}`)], 'status');
    if (result.ok) found.push(...result.stdout.split('\0').filter((file) => file !== ''));
  }
  const linked = await behindLinks(folder, found);
  return [...new Set(found.map((file) => linked.get(file) ?? file))];
}

export async function ignoredInTheWay(reader: Reader, to: string): Promise<string[]> {
  const files = await untrackedInTheWay(reader, to);
  if (files.length === 0) return [];
  const ignored = textOf(await reader.read(['check-ignore', '--stdin', '-z'], 'status', `${files.join('\0')}\0`)).split('\0').filter((file) => file !== '');
  if (ignored.length === 0 || ignored.length > askedPaths) return ignored;
  const [here, there] = await Promise.all([reader.read(['hash-object', '--', ...ignored], 'status').then(textOf), reader.read(['ls-tree', '-r', '-z', to, '--', ...ignored], 'status').then(textOf)]);
  const texts = here.split('\n');
  return ignored.filter((file, at) => !there.includes(` blob ${texts[at] ?? ''}\t${file}\0`));
}

export async function lossesOf(reader: Reader, to: string): Promise<LossList> {
  const [changed, inTheWay] = await Promise.all([rowsOf(reader, ['diff', 'HEAD', ...fileChanges, '--']), untrackedInTheWay(reader, to)]);
  const found = new Map<string, What>(changed.map((row) => [row.path, whatOf(row.status)]));
  for (const file of inTheWay) found.set(file, 'untracked');
  return listed(found);
}

async function ownResult(reader: Reader, gitDir: string, { kind, commit }: InProgress): Promise<MergeTreeResult | null> {
  if (commit === null || kind === 'am' || kind === 'bisect') return null;
  if (kind === 'rebase' && !fs.existsSync(path.join(gitDir, 'MERGE_MSG'))) return null;
  const line = kind === 'merge' ? `HEAD ${commit}` : kind === 'revert' ? `${commit} -- HEAD ${commit}^` : `${commit}^ -- HEAD ${commit}`;
  const result = await reader.read(['merge-tree', '--stdin', '--write-tree', '--name-only', '--no-messages', '-z'], 'diff', `${line}\n`);
  return result.ok ? parseMergeTree(result.stdout) : null;
}

async function startOf(gitDir: string): Promise<string> {
  for (const name of ['rebase-merge', 'rebase-apply']) {
    const sha = (await fs.promises.readFile(path.join(gitDir, name, 'orig-head'), 'utf8').catch(() => '')).trim();
    if (sha !== '') return sha;
  }
  return '';
}

export async function madeInRebase({ read }: Reader, gitDir: string, { kind, onto }: InProgress): Promise<MadeList> {
  const start = kind === 'rebase' ? await startOf(gitDir) : '';
  if (onto === null || start === '') return { commits: [], more: 0 };
  const commitsOf = async (tip: string, not: string[]) => {
    const lines = textOf(await read(['log', '--format=%H%x1f%ae %at%x1f%s', tip, '--not', ...not, '--'], 'log')).split('\n');
    return lines.filter((line) => line !== '').map((line) => {
      const [sha = '', author = '', subject = ''] = line.split('\x1f');
      return { sha, author, subject };
    });
  };
  const [now, before] = await Promise.all([commitsOf('HEAD', [onto, start]), commitsOf(start, [onto])]);
  const moved = new Set(before.map((commit) => commit.author));
  const made = now.filter((commit) => !moved.has(commit.author));
  return { commits: made.slice(0, shownCommits).map(({ sha, subject }) => ({ sha, subject })), more: Math.max(0, made.length - shownCommits) };
}

export async function stepLossesOf(reader: Reader, gitDir: string, state: InProgress, step: 'skip' | 'abort', editsOf: (paths: string[]) => Promise<readonly string[]>): Promise<LossList> {
  const hard = state.kind === 'rebase';
  const own = await ownResult(reader, gitDir, state);
  const start = hard && step === 'abort' ? textOf(await reader.read(['rev-parse', '--verify', '-q', (await startOf(gitDir)) || 'HEAD'])) : '';
  const [staged, open, inTheWay] = await Promise.all([
    rowsOf(reader, ['diff-index', '--cached', ...fileChanges, own?.tree ?? 'HEAD', '--']),
    rowsOf(reader, ['diff', ...fileChanges, '--']),
    start === '' ? [] : untrackedInTheWay(reader, start),
  ]);
  const conflicts = new Set([...staged, ...open].filter((row) => row.status === 'U').map((row) => row.path));
  const resolved = new Set(own?.files);
  const found = new Map<string, What>();
  if (hard) for (const row of open) if (!conflicts.has(row.path)) found.set(row.path, whatOf(row.status));
  for (const row of staged) if (!conflicts.has(row.path)) found.set(row.path, resolved.has(row.path) ? 'resolved' : whatOf(row.status));
  if (conflicts.size > 0) for (const file of await editsOf([...conflicts])) found.set(file, 'resolved');
  for (const file of inTheWay) found.set(file, 'untracked');
  return listed(found);
}
