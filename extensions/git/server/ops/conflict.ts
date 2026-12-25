import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitBlob, GitReadKind, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { repoPathProblem, s4Titles, type BlobRef, type Conflict, type ConflictSide, type ConflictSides, type GitPart } from '../../shared.ts';
import { isImage, largeText, parseLfsPointer } from '../commit.ts';
import { readInProgress } from '../state.ts';
import { parseNumstat } from './index.ts';

export type ConflictPart = GitPart<never, 'conflict' | 'conflictSides' | 'conflictEdits' | 'conflictSave' | 'conflictPick' | 'conflictReset' | 'mergeToolRun'>;

type Stage = { mode: string; sha: string };
export type Stages = { base: Stage | null; ours: Stage | null; theirs: Stage | null };
type Side = z.input<typeof ConflictSide>;
type Blob = z.input<typeof BlobRef>;

const emptyBlob = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
const bigFile = 64 * 1024 * 1024;

const stageNames = { '1': 'base', '2': 'ours', '3': 'theirs' } as const;

export function parseStages(output: string): Stages {
  const stages: Stages = { base: null, ours: null, theirs: null };
  for (const record of output.split('\0')) {
    const match = /^(\d{6}) ([0-9a-f]+) ([123])\t/.exec(record);
    if (match !== null) stages[stageNames[match[3] as '1' | '2' | '3']] = { mode: match[1] as string, sha: match[2] as string };
  }
  return stages;
}

export const hasMarks = (text: string): boolean => /^<{7}(?: |\r?$)/m.test(text) && /^={7}\r?$/m.test(text) && /^>{7}(?: |\r?$)/m.test(text);

export const withoutLabels = (text: string): string => text.replace(/\r\n/g, '\n').replace(/^([<|>])\1{6}(?: .*)?$/gm, (_mark, char: string) => char.repeat(7));

export function toolArgs(args: string, values: Readonly<Record<string, string>>): string[] {
  const parts: string[] = [];
  let part = '';
  let quoted = false;
  let started = false;
  for (const char of args) {
    if (char === '"') {
      quoted = !quoted;
      started = true;
    } else if (/\s/.test(char) && !quoted) {
      if (started) parts.push(part);
      part = '';
      started = false;
    } else {
      part += char;
      started = true;
    }
  }
  if (started) parts.push(part);
  return parts.map((item) => item.replace(/\$\{(\w+)\}/g, (all, name: string) => values[name] ?? all));
}

function repoPath(file: string): string {
  const clean = file.replaceAll('\\', '/');
  if (repoPathProblem(clean) !== null) throw new Error(`"${file}" is not a path in the Repo.`);
  return clean;
}

const literal = (file: string): string => `:(literal)${repoPath(file)}`;

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function decoded(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try {
    return utf8.decode(bytes);
  } catch {
    return null;
  }
}

export function createConflict(git: GitServer): ConflictPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };

  async function read(repo: string, args: string[], kind: GitReadKind, input?: string): Promise<string> {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind, wait: 'user', ...(input === undefined ? {} : { input }) });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    return result.stdout;
  }

  async function stagesOf(repo: string, file: string): Promise<Stages> {
    const stages = parseStages(await read(repo, ['ls-files', '-u', '-z', '--', literal(file)], 'status'));
    if (stages.base === null && stages.ours === null && stages.theirs === null) throw new Error(`${file} is not in conflict.`);
    return stages;
  }

  async function bytesOf(repo: string, sha: string): Promise<Buffer> {
    const result = await git.api.core.repos.readBytes({ folder: folderOf(repo), args: ['cat-file', 'blob', sha], kind: 'blob', wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() || `git cat-file failed: ${result.reason}.`);
    return result.bytes;
  }

  async function mergedText(repo: string, algorithm: 'histogram' | 'myers', ours: string, base: string, theirs: string): Promise<string> {
    let text = '';
    await git.api.core.repos.stream({ folder: folderOf(repo), args: ['merge-file', '-p', `--diff-algorithm=${algorithm}`, '--object-id', ours, base, theirs], kind: 'blob', wait: 'user' }, (part) => {
      text += part;
    }).done;
    return text;
  }

  async function allStages(repo: string): Promise<ReadonlyMap<string, Stages>> {
    const records = new Map<string, string>();
    for (const record of (await read(repo, ['ls-files', '-u', '-z'], 'status')).split('\0')) {
      const file = record.slice(record.indexOf('\t') + 1);
      if (record !== '') records.set(file, `${records.get(file) ?? ''}${record}\0`);
    }
    return new Map([...records].map(([file, all]) => [file, parseStages(all)]));
  }

  async function notAsMerged(repo: string): Promise<ReadonlySet<string> | null> {
    const counts = await read(repo, ['diff', '--numstat', '-z', '--no-renames', 'AUTO_MERGE', '--'], 'diff').catch(() => null);
    return counts === null ? null : new Set(parseNumstat(counts).keys());
  }

  async function edited(repo: string, file: string, stages: Stages, asMerged: boolean): Promise<{ edited: boolean; marked: boolean }> {
    const sides = [stages.ours, stages.theirs].filter((side) => side !== null);
    const stat = await fs.promises.lstat(fileOf(repo, file)).catch(() => null);
    if (stat === null || !stat.isFile() || sides.some((side) => side.mode === '160000')) return { edited: false, marked: false };
    if (stat.size > bigFile) return { edited: false, marked: false };
    const bytes = await fs.promises.readFile(fileOf(repo, file));
    const now = bytes.toString('latin1').replace(/\r\n/g, '\n');
    const text = bytes.toString('utf8');
    const marked = hasMarks(text);
    if (asMerged) return { edited: false, marked };
    for (const side of [...sides, ...(stages.base === null ? [] : [stages.base])]) {
      const blob = await bytesOf(repo, side.sha);
      const pointer = parseLfsPointer(blob.subarray(0, 1024).toString('utf8'));
      if (blob.toString('latin1').replace(/\r\n/g, '\n') === now || (pointer !== null && pointer.size === stat.size)) return { edited: false, marked };
    }
    if (stages.ours === null || stages.theirs === null) return { edited: true, marked };
    for (const algorithm of ['histogram', 'myers'] as const) if (withoutLabels(await mergedText(repo, algorithm, stages.ours.sha, stages.base?.sha ?? emptyBlob, stages.theirs.sha)) === withoutLabels(text)) return { edited: false, marked };
    return { edited: true, marked };
  }

  const fileOf = (repo: string, file: string): string => path.join(folderOf(repo), ...repoPath(file).split('/'));

  async function names(repo: string, result: string | null): Promise<{ ours: string; theirs: string }> {
    const known = await Promise.resolve(git.progress.actions.stateNames({ repo })).catch(() => null);
    const branch = known?.ours ?? (await read(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], 'meta').catch(() => '')).trim();
    const marked = /^>{7} (.+?)\r?$/m.exec(result ?? '')?.[1];
    return { ours: branch === '' ? 'Mine' : branch, theirs: known?.theirs ?? marked ?? 'Theirs' };
  }

  async function conflict({ repo, path: file }: { repo: string; path: string }): Promise<z.input<typeof Conflict>> {
    const stages = await stagesOf(repo, file);
    const shown = (['base', 'ours', 'theirs'] as const).filter((name) => stages[name] !== null);
    const sizes = new Map<string, number>();
    for (const line of (await read(repo, ['cat-file', '--batch-check'], 'meta', `${shown.map((name) => stages[name]?.sha).join('\n')}\n`)).split('\n')) {
      const [sha, , size] = line.split(' ');
      if (sha !== undefined && size !== undefined) sizes.set(sha, Number(size));
    }
    const submodule = shown.some((name) => stages[name]?.mode === '160000');
    const texts = new Map<string, string | null>();
    if (!submodule) {
      for (const name of shown) {
        const sha = (stages[name] as Stage).sha;
        texts.set(sha, (sizes.get(sha) ?? 0) > largeText ? null : await read(repo, ['cat-file', 'blob', sha], 'blob'));
      }
    }
    const pointers = new Map([...texts].map(([sha, text]) => [sha, text === null ? null : parseLfsPointer(text)]));
    const lfs = [...pointers.values()].some((pointer) => pointer !== null);
    const binary = [...texts.values()].some((text) => text === null || text.includes('\0') || text.includes(String.fromCharCode(0xfffd)));
    const full = fileOf(repo, file);
    const bytes = fs.existsSync(full) && fs.statSync(full).isFile() && fs.statSync(full).size <= largeText ? fs.readFileSync(full) : null;
    const result = bytes === null ? null : decoded(bytes);
    const kind = submodule ? 'submodule' : lfs ? 'lfs' : isImage(file) ? 'image' : binary || (bytes !== null && result === null) ? 'binary' : 'text';
    const commonDir = lfs ? path.resolve(folderOf(repo), (await read(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'meta')).trim()) : '';
    const blobUrl = (blob: { rev: string; path: string } | { lfs: string }): string => git.api.core.repos.blobUrl({ folder: folderOf(repo), ...blob } as GitBlob);
    const blobOf = (stage: '1' | '2' | '3', sha: string): Blob | null => {
      if (kind === 'text' || kind === 'submodule') return null;
      const pointer = pointers.get(sha) ?? null;
      if (pointer === null) return { url: blobUrl({ rev: `:${stage}`, path: repoPath(file) }), size: sizes.get(sha) ?? 0, lfs: null };
      const here = fs.existsSync(path.join(commonDir, 'lfs', 'objects', pointer.oid.slice(0, 2), pointer.oid.slice(2, 4), pointer.oid));
      return { url: blobUrl({ lfs: pointer.oid }), size: pointer.size, lfs: { oid: pointer.oid, size: pointer.size, here } };
    };
    const sideOf = (name: 'base' | 'ours' | 'theirs', stage: '1' | '2' | '3'): Side | null => {
      const found = stages[name];
      if (found === null) return null;
      return { text: kind === 'text' ? (texts.get(found.sha) ?? null) : null, blob: blobOf(stage, found.sha), sha: found.sha };
    };
    return {
      kind,
      base: sideOf('base', '1'),
      ours: sideOf('ours', '2'),
      theirs: sideOf('theirs', '3'),
      result: kind === 'text' ? result : null,
      names: await names(repo, result),
      crlf: (result ?? texts.get(stages.ours?.sha ?? '') ?? '').includes('\r\n'),
    };
  }

  async function conflictSides({ repo, path: file }: { repo: string; path: string }): Promise<z.input<typeof ConflictSides>> {
    const stages = await stagesOf(repo, file);
    const meta = await git.state.meta(folderOf(repo));
    const other = 'error' in meta ? null : (readInProgress(meta.gitDir)?.commit ?? null);
    const commits = async (range: string) => {
      if (other === null) return [];
      const out = await read(repo, ['log', '-n', '50', '--format=%H%x1f%s%x1f%aN%x1f%at', range, '--', literal(file)], 'log').catch(() => '');
      return out.split('\n').flatMap((line) => {
        const [sha = '', subject = '', author = '', time = '0'] = line.split('\x1f');
        return sha === '' ? [] : [{ sha, subject, author, time: Number(time) * 1000 }];
      });
    };
    const status = (side: 'ours' | 'theirs') => (stages[side] === null ? 'deleted' : stages.base === null ? 'added' : 'modified') as 'modified' | 'added' | 'deleted';
    const [ours, theirs, whole] = await Promise.all([commits(`${other}..HEAD`), commits(`HEAD..${other}`), isWhole(repo, file, stages)]);
    return { ours: { status: status('ours'), commits: ours }, theirs: { status: status('theirs'), commits: theirs }, whole };
  }

  async function isWhole(repo: string, file: string, { base, ours, theirs }: Stages): Promise<boolean> {
    const [first, second] = [ours, theirs, base].filter((stage) => stage !== null);
    if (first === undefined || second === undefined) return false;
    const [counts, filter] = await Promise.all([read(repo, ['diff', '--numstat', first.sha, second.sha], 'diff').catch(() => ''), read(repo, ['check-attr', 'filter', '--', repoPath(file)], 'meta').catch(() => '')]);
    return counts.startsWith('-\t-\t') || filter.trimEnd().endsWith(': lfs');
  }

  const stage = (repo: string, file: string, title: string) => git.queue.runOperation(repo, { kind: 'stage', title, network: false, steps: [{ args: ['add', '--', literal(file)] }] });

  return {
    data: {},
    actions: {
      conflict,
      conflictSides,
      async conflictEdits({ repo, paths }) {
        const found = { edited: [] as string[], marked: [] as string[], gone: { ours: [] as string[], theirs: [] as string[] } };
        const [all, changed] = await Promise.all([allStages(repo), notAsMerged(repo)]);
        for (const file of paths) {
          const stages = all.get(repoPath(file));
          if (stages === undefined) continue;
          for (const side of ['ours', 'theirs'] as const) if (stages[side] === null) found.gone[side].push(file);
          const answer = await edited(repo, file, stages, changed !== null && !changed.has(repoPath(file)));
          if (answer.edited) found.edited.push(file);
          if (answer.marked) found.marked.push(file);
        }
        return found;
      },
      async conflictSave({ repo, path: file, text, was }) {
        await stagesOf(repo, file);
        if (was !== undefined && (await fs.promises.readFile(fileOf(repo, file)).then(decoded, () => null)) !== was) return { changed: true as const };
        await fs.promises.writeFile(fileOf(repo, file), text, 'utf8');
        return stage(repo, file, s4Titles.conflictSave);
      },
      async conflictPick({ repo, path: file, side }) {
        const stages = await stagesOf(repo, file);
        const chosen = stages[side];
        const steps =
          chosen === null
            ? [{ args: ['rm', '-q', '-f', '--', literal(file)] }]
            : chosen.mode === '160000'
              ? [{ args: ['update-index', '--cacheinfo', `160000,${chosen.sha},${repoPath(file)}`] }]
              : [{ args: ['checkout', `--${side}`, '--', literal(file)] }, { args: ['add', '--', literal(file)] }];
        return git.queue.runOperation(repo, { kind: 'stage', title: s4Titles.conflictPick, network: false, steps });
      },
      conflictReset: ({ repo, path: file }) => git.queue.runOperation(repo, { kind: 'conflictReset', title: s4Titles.conflictReset, network: false, steps: [{ args: ['checkout', '-m', '--', literal(file)] }] }),
      async mergeToolRun({ repo, path: file, tool }) {
        const found = (git.api.settings.get('externalMergeTools') ?? []).find((item) => item.name === tool);
        if (found === undefined) return { code: null, resolved: false, error: `No external merge tool is named ${tool}.` };
        const stages = await stagesOf(repo, file);
        const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'harness-merge-'));
        try {
          const { name: stem, ext } = path.parse(repoPath(file));
          const values: Record<string, string> = { merged: fileOf(repo, file), name: repoPath(file) };
          for (const [name, label] of [['base', 'BASE'], ['ours', 'LOCAL'], ['theirs', 'REMOTE']] as const) {
            const target = path.join(temp, `${stem}.${label}${ext}`);
            const sha = stages[name]?.sha;
            await fs.promises.writeFile(target, sha === undefined || stages[name]?.mode === '160000' ? '' : await bytesOf(repo, sha));
            values[name === 'ours' ? 'local' : name === 'theirs' ? 'remote' : 'base'] = target;
          }
          const ran = await git.api.core.programs.start({ command: found.program, args: toolArgs(found.args, values), cwd: folderOf(repo), wait: true });
          if (ran.error !== null) return { code: ran.code, resolved: false, error: ran.error };
          if (ran.code !== 0) return { code: ran.code, resolved: false, error: null };
          const text = await fs.promises.readFile(values.merged as string, 'utf8').catch(() => null);
          if (text !== null && hasMarks(text)) return { code: ran.code, resolved: false, error: null };
          const { operation } = await stage(repo, file, s4Titles.conflictSave);
          return { code: ran.code, resolved: operation.state === 'done', error: operation.state === 'done' ? null : operation.output.trim().split('\n').slice(-3).join('\n') };
        } finally {
          await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => undefined);
        }
      },
    },
  };
}
