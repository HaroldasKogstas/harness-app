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

export function mentionPath(cwd: string, target: string): string {
  const relative = path.relative(cwd, target);
  return (relative === '' || relative.startsWith('..') || path.isAbsolute(relative) ? target : relative).replaceAll(path.sep, '/');
}

export const projectFiles: MentionProvider = async ({ cwd, folders }) => {
  const items: MentionItem[] = [];
  const seen = new Set<string>();
  for (const folder of folders) {
    const files = (await gitFiles(folder)) ?? (await walkedFiles(folder));
    const add = (kind: MentionItem['kind'], relative: string): void => {
      const insert = mentionPath(cwd, path.join(folder, relative)) + (kind === 'folder' ? '/' : '');
      if (seen.has(insert)) return;
      seen.add(insert);
      items.push({ kind, label: insert, insert: mentionText(insert) });
    };
    for (const file of files) {
      const parts = file.split('/');
      for (let depth = 1; depth < parts.length; depth++) add('folder', parts.slice(0, depth).join('/'));
      add('file', file);
    }
  }
  return items;
};

export type Mentions = { list(context: MentionContext): Promise<MentionItem[]> };

export function createMentions(providers: readonly MentionProvider[] = [projectFiles]): Mentions {
  return {
    async list(context) {
      return (await Promise.all(providers.map((provider) => provider(context).catch(() => [])))).flat();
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
