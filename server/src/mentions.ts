import fsp from 'node:fs/promises';
import path from 'node:path';
import { draftAtEnd, draftText, type Draft } from '@harness/protocol/draft';
import { mentionText, type MentionItem } from '@harness/protocol/mentions';
import { listBytes, runGit } from './worktrees.ts';

export type MentionContext = { cwd: string; folders: readonly string[] };
export type MentionProvider = (context: MentionContext) => Promise<MentionItem[]>;

const walkedMost = 20000;

async function gitFiles(folder: string): Promise<string[] | null> {
  const stdout = await runGit(folder, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: listBytes });
  return stdout === null ? null : [...new Set(stdout.split('\0').filter((name) => name !== ''))];
}

async function walkedFiles(folder: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (relative: string): Promise<void> => {
    let entries;
    try {
      entries = await fsp.readdir(path.join(folder, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= walkedMost) return;
      const name = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== '.git' && entry.name !== 'node_modules') await visit(name);
      } else files.push(name);
    }
  };
  await visit('');
  return files;
}

const slashed = (file: string): string => file.replaceAll(path.sep, '/');

export function mentionPath(cwd: string, target: string): string {
  const relative = path.relative(cwd, target);
  return slashed(relative === '' || relative.startsWith('..') || path.isAbsolute(relative) ? target : relative);
}

export const projectFiles: MentionProvider = async ({ cwd, folders }) => {
  const items: MentionItem[] = [];
  const seen = new Set<string>();
  for (const folder of folders) {
    const known = (await gitFiles(folder)) ?? [];
    const files = known.length === 0 ? await walkedFiles(folder) : known;
    const place = path.relative(folder, cwd) === '' ? '' : `${mentionPath(cwd, folder)}/`;
    const inner = path.relative(folder, cwd);
    const listed = inner === '' || inner.startsWith('..') || path.isAbsolute(inner) ? null : `${slashed(inner)}/`;
    const parents = new Set<string>();
    const add = (kind: MentionItem['kind'], relative: string): void => {
      const insert = `${place}${relative}${kind === 'folder' ? '/' : ''}`;
      if (seen.has(insert)) return;
      seen.add(insert);
      items.push({ kind, label: insert, insert: mentionText(insert) });
    };
    for (const file of files) {
      if (listed !== null && file.startsWith(listed)) continue;
      const missing: string[] = [];
      for (let end = file.lastIndexOf('/'); end > 0; end = file.lastIndexOf('/', end - 1)) {
        const parent = file.slice(0, end);
        if (parents.has(parent)) break;
        parents.add(parent);
        missing.push(parent);
      }
      for (const parent of missing.reverse()) add('folder', parent);
      add('file', file);
    }
  }
  return items;
};

const contextsKept = 4;

export type Mentions = { list(context: MentionContext): Promise<MentionItem[]>; follow(context: MentionContext, reply: (items: MentionItem[]) => void): Promise<void> };

export function createMentions(providers: readonly MentionProvider[] = [projectFiles]): Mentions {
  const kept = new Map<string, MentionItem[]>();
  const list = async (context: MentionContext): Promise<MentionItem[]> => (await Promise.all(providers.map((provider) => provider(context).catch(() => [])))).flat();
  return {
    list,
    async follow(context, reply) {
      const key = JSON.stringify([context.cwd, context.folders]);
      const known = kept.get(key);
      if (known !== undefined) reply(known);
      const items = await list(context);
      kept.delete(key);
      kept.set(key, items);
      if (kept.size > contextsKept) kept.delete(kept.keys().next().value as string);
      if (known === undefined || known.length !== items.length || known.some((item, index) => item.insert !== items[index]?.insert)) reply(items);
    },
  };
}

export function attachMention(draft: Draft, mention: string): Draft {
  const text = draftText(draft.parts);
  const added = `${text === '' || /\s$/.test(text) ? '' : ' '}${mention} `;
  const last = draft.parts.at(-1);
  const parts = last?.kind === 'text' ? [...draft.parts.slice(0, -1), { kind: 'text' as const, text: last.text + added }] : [...draft.parts, { kind: 'text' as const, text: added }];
  return draftAtEnd(parts);
}
