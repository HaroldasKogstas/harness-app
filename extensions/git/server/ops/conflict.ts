import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitBlob, GitReadKind, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s4Titles, type BlobRef, type Conflict, type ConflictSide, type ConflictSides, type GitPart } from '../../shared.ts';
import { isImage, largeText, parseLfsPointer } from '../commit.ts';
import { readInProgress } from '../state.ts';

export type ConflictPart = GitPart<never, 'conflict' | 'conflictSides' | 'conflictSave' | 'conflictPick' | 'conflictReset' | 'mergeToolRun'>;

type Stage = { mode: string; sha: string };
export type Stages = { base: Stage | null; ours: Stage | null; theirs: Stage | null };
type Side = z.input<typeof ConflictSide>;
type Blob = z.input<typeof BlobRef>;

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
  if (clean.startsWith('/') || /^[a-z]:/i.test(clean) || clean.split('/').some((part) => part === '..' || part === '.git')) throw new Error(`"${file}" is not a path in the Repo.`);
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
    const [ours, theirs] = await Promise.all([commits(`${other}..HEAD`), commits(`HEAD..${other}`)]);
    return { ours: { status: status('ours'), commits: ours }, theirs: { status: status('theirs'), commits: theirs } };
  }

  const stage = (repo: string, file: string, title: string) => git.queue.runOperation(repo, { kind: 'stage', title, network: false, steps: [{ args: ['add', '--', literal(file)] }] });

  return {
    data: {},
    actions: {
      conflict,
      conflictSides,
      async conflictSave({ repo, path: file, text }) {
        await stagesOf(repo, file);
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
            await fs.promises.writeFile(target, sha === undefined || stages[name]?.mode === '160000' ? '' : await read(repo, ['cat-file', 'blob', sha], 'blob'), 'utf8');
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
