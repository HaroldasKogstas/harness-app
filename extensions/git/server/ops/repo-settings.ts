import fs from 'node:fs';
import path from 'node:path';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { s4Titles, type GitPart, type Step } from '../../shared.ts';
import { gitignoreTemplates } from './gitignore-templates.ts';

export type RepoSettingsPart = GitPart<'repoSettings', 'setRepoSettings' | 'gitignoreTemplates' | 'gitignoreAdd'>;

const localKeys = { userName: 'user.name', userEmail: 'user.email', template: 'commit.template', defaultRemote: 'remote.pushdefault' } as const;
const globalKeys = { globalName: 'user.name', globalEmail: 'user.email' } as const;

type Field = keyof typeof localKeys | keyof typeof globalKeys;

export function parseConfigList(output: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split('\n')) {
    const trimmed = line.replace(/\r$/, '');
    if (trimmed === '') continue;
    const space = trimmed.indexOf(' ');
    values.set((space === -1 ? trimmed : trimmed.slice(0, space)).toLowerCase(), space === -1 ? '' : trimmed.slice(space + 1));
  }
  return values;
}

export function configSteps(current: Partial<Record<Field, string | null>>, patch: Partial<Record<Field, string | null | undefined>>): Step[] {
  const steps: Step[] = [];
  for (const [field, raw] of Object.entries(patch) as Array<[Field, string | null | undefined]>) {
    if (raw === undefined) continue;
    const value = raw === null || raw.trim() === '' ? null : raw.trim();
    const now = current[field] ?? null;
    if (value === now) continue;
    const scope = field in globalKeys ? '--global' : '--local';
    const key = field in globalKeys ? globalKeys[field as keyof typeof globalKeys] : localKeys[field as keyof typeof localKeys];
    if (value === null) steps.push({ args: ['config', scope, '--unset', key] });
    else steps.push({ args: ['config', scope, '--end-of-options', key, value] });
  }
  return steps;
}

export function appendTemplate(existing: string | null, name: string, text: string): string {
  const end = existing?.includes('\r\n') === true ? '\r\n' : '\n';
  const head = existing === null || existing === '' ? '' : existing.endsWith('\n') ? `${existing}${end}` : `${existing}${end}${end}`;
  return `${head}# ${name}${end}${text.split('\n').join(end)}${end}`;
}

export function createRepoSettings(git: GitServer): RepoSettingsPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const commonOf = async (repo: string): Promise<string> => {
    const meta = await git.state.meta(folderOf(repo));
    if ('error' in meta) throw new Error(meta.error);
    return path.resolve(meta.commonDir).toLowerCase();
  };
  const readList = async (folder: string, args: string[]): Promise<Map<string, string>> => {
    const result = await git.api.core.repos.read({ folder, args, kind: 'meta', wait: 'user' });
    return parseConfigList(result.ok ? result.stdout : '');
  };
  const leanTarget = async (repo: string): Promise<string | null> => {
    const [row] = await git.api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', [`lean:${await commonOf(repo)}`]);
    return row?.value ?? null;
  };
  const current = async (folder: string): Promise<Record<Field, string | null>> => {
    const [local, global] = await Promise.all([
      readList(folder, ['config', '--local', '--get-regexp', '^(user\\.(name|email)|commit\\.template|remote\\.pushdefault)$']),
      readList(folder, ['config', '--global', '--get-regexp', '^user\\.(name|email)$']),
    ]);
    return {
      userName: local.get(localKeys.userName) ?? null,
      userEmail: local.get(localKeys.userEmail) ?? null,
      template: local.get(localKeys.template) ?? null,
      defaultRemote: local.get(localKeys.defaultRemote) ?? null,
      globalName: global.get(globalKeys.globalName) ?? null,
      globalEmail: global.get(globalKeys.globalEmail) ?? null,
    };
  };
  const changedAll = (): void => {
    for (const repo of git.repos.openIds()) git.api.changed('repoSettings', repo);
  };

  return {
    data: {
      repoSettings: async (repo) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null || 'error' in (await git.state.meta(folder))) return null;
        const [values, lean, lfs] = await Promise.all([current(folder), leanTarget(repo), Promise.resolve(git.lfs.data.lfsState(repo)).catch(() => null)]);
        return { ...values, leanTarget: lean, lfs: lfs ?? { installed: false, on: false, tracked: [], macro: [] } };
      },
    },
    actions: {
      setRepoSettings: async ({ repo, leanTarget: lean, ...patch }) => {
        const folder = folderOf(repo);
        if (lean !== undefined) {
          const value = lean === null || lean.trim() === '' ? null : lean.trim();
          await git.api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', [`lean:${await commonOf(repo)}`, value]);
        }
        const steps = configSteps(await current(folder), patch);
        if (steps.length === 0) {
          changedAll();
          return { operation: null };
        }
        try {
          return await git.queue.runOperation(repo, { kind: 'repoSettings', title: s4Titles.repoSettings, steps, network: false });
        } finally {
          changedAll();
        }
      },
      gitignoreTemplates: () => ({ names: Object.keys(gitignoreTemplates).sort(compareText) }),
      gitignoreAdd: async ({ repo, name }) => {
        const text = gitignoreTemplates[name];
        if (text === undefined) return { error: `No template named ${name}.` };
        const file = path.join(folderOf(repo), '.gitignore');
        try {
          const existing = fs.existsSync(file) ? await fs.promises.readFile(file, 'utf8') : null;
          await fs.promises.writeFile(file, appendTemplate(existing, name, text));
        } catch (error) {
          return { error: `The .gitignore file could not be written: ${(error as Error).message}` };
        }
        await Promise.resolve(git.refresh.actions.refresh({ repo })).catch(() => null);
        return { error: null };
      },
    },
  };
}
