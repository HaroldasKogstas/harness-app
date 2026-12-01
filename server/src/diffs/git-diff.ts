import fs from 'node:fs';
import path from 'node:path';
import { parseGitDiff, type FileChange } from '@harness/protocol/diffs';
import { compareText } from '@harness/protocol/list-sort';
import { oneRunAtATime } from '../git/one-run.ts';
import { listBytes, quietDiff, runGit, type GitOptions } from '../worktrees.ts';
import { diffHunks, lineCounts } from './lines.ts';

const headBytes = 8 * 1024;
const largeText = 2 * 1024 * 1024;
const diffMost = 4 * 1024 * 1024;
const untrackedMost = 200;
const untrackedTextMost = 4 * 1024 * 1024;

function headOf(file: string): Buffer {
  const handle = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(headBytes);
    return head.subarray(0, fs.readSync(handle, head, 0, headBytes, 0));
  } finally {
    fs.closeSync(handle);
  }
}

import type { GitDiffKind } from '@harness/extension-api';

const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

function run(cwd: string, args: string[], options: GitOptions = {}): Promise<string | null> {
  return runGit(cwd, ['-c', 'core.quotepath=off', ...args], { maxBuffer: listBytes, ...options });
}

async function baseOf(top: string, kind: GitDiffKind): Promise<string | null> {
  const head = (await run(top, ['rev-parse', '--verify', '-q', 'HEAD']))?.trim() || null;
  if (kind === 'uncommitted') return head ?? emptyTree;
  if (head === null) return null;
  for (const ref of ['origin/HEAD', 'main', 'master']) {
    const base = (await run(top, ['merge-base', 'HEAD', ref]))?.trim();
    if (base) return base;
  }
  return null;
}

function size(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

const diffRuns = oneRunAtATime<FileChange[] | null>();

export function gitDiff(folder: string, kind: GitDiffKind): Promise<FileChange[] | null> {
  return diffRuns(`${path.resolve(folder).toLowerCase()}|${kind}`, () => readGitDiff(folder, kind));
}

async function readGitDiff(folder: string, kind: GitDiffKind): Promise<FileChange[] | null> {
  if (!fs.existsSync(folder)) return null;
  const top = (await run(folder, ['rev-parse', '--show-toplevel']))?.trim();
  if (!top) return null;
  const base = await baseOf(top, kind);
  if (base === null) return null;
  const output = await run(top, [...quietDiff, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '-U3', base], { cutAt: diffMost });
  if (output === null) return null;
  const files = parseGitDiff(output, path.resolve(top));
  if (output.length >= diffMost) {
    files.pop();
    const counts = await run(top, [...quietDiff, 'diff', '--numstat', '-z', '--no-renames', base]);
    if (counts === null) return null;
    const shown = new Set(files.map((file) => file.path));
    for (const entry of counts.split('\0')) {
      const [added = '', removed = '', ...name] = entry.split('\t');
      const file = path.join(path.resolve(top), name.join('\t'));
      if (name.length === 0 || shown.has(file)) continue;
      const binary = { oldSize: 0, newSize: 0, ...(added === '-' ? {} : { large: true as const }) };
      files.push({ path: file, hunks: [], added: Number(added) || 0, removed: Number(removed) || 0, created: false, deleted: false, partial: false, subagent: false, subagentOnly: false, outside: false, binary });
    }
  }
  const sized = files.filter((file) => file.binary !== null);
  const objects = sized.map((file) => `${base}:${path.relative(top, file.path).split(path.sep).join('/')}\n`).join('');
  const oldSizes = sized.length === 0 ? [] : ((await run(top, ['cat-file', '--batch-check=%(objectsize)'], { input: objects })) ?? '').split('\n');
  sized.forEach((file, index) => {
    const oldSize = Number(oldSizes[index] ?? 0);
    file.created ||= Number.isNaN(oldSize);
    file.deleted ||= !fs.existsSync(file.path);
    file.binary = { ...file.binary, oldSize: file.created ? 0 : oldSize, newSize: file.deleted ? 0 : size(file.path) };
  });
  const untracked = ((await run(top, ['ls-files', '--others', '--exclude-standard', '-z'])) ?? '').split('\0').filter((name) => name !== '');
  let opened = 0;
  let textBytes = 0;
  for (const name of untracked) {
    const file = path.join(path.resolve(top), name);
    const fields = { path: file, created: true, deleted: false, partial: false, subagent: false, subagentOnly: false, outside: false };
    try {
      const newSize = fs.statSync(file).size;
      if (opened++ >= untrackedMost) files.push({ ...fields, hunks: [], added: 0, removed: 0, binary: { oldSize: 0, newSize, large: true } });
      else if (headOf(file).includes(0)) files.push({ ...fields, hunks: [], added: 0, removed: 0, binary: { oldSize: 0, newSize } });
      else if (newSize > largeText || textBytes + newSize > untrackedTextMost) files.push({ ...fields, hunks: [], added: 0, removed: 0, binary: { oldSize: 0, newSize, large: true } });
      else {
        textBytes += newSize;
        const hunks = diffHunks('', fs.readFileSync(file, 'utf8'));
        files.push({ ...fields, hunks, ...lineCounts(hunks), binary: null });
      }
    } catch {
      continue;
    }
  }
  return files.sort((a, b) => compareText(a.path, b.path));
}

export async function gitBaseText(folder: string, kind: GitDiffKind, file: string): Promise<string | null> {
  if (!fs.existsSync(folder)) return null;
  const top = (await run(folder, ['rev-parse', '--show-toplevel']))?.trim();
  if (!top) return null;
  const base = await baseOf(top, kind);
  if (base === null) return null;
  const name = path.relative(path.resolve(top), file).split(path.sep).join('/');
  return (await run(top, ['show', `${base}:${name}`])) ?? '';
}
