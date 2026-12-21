import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GitOperationStart, z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { argsOf, bashArgs, checked, CustomCommand, expandValues, Revision, urlValue, type CommandTarget, type GitPart, type SharedCommand, type Step } from '../../shared.ts';

export type CommandsPart = GitPart<'commands', 'commandSave' | 'commandRemove' | 'commandMove' | 'commandRun' | 'commandAllow'>;

type Command = z.infer<typeof CustomCommand>;
type Shared = z.infer<typeof SharedCommand>;
type Target = z.infer<typeof CommandTarget>;

export const sharedFile = path.join('.fork', 'custom-commands.json');
export const sharedPrefix = 'shared:';

const canonical = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(canonical) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])])) : value;

export const hashOf = (item: unknown): string => createHash('sha256').update(JSON.stringify(canonical(item))).digest('hex');

const blank: Omit<Command, 'id' | 'name' | 'target' | 'kind'> = { scope: 'repo', program: '', args: '', script: '', url: '', controls: [], showOutput: false, refresh: true };

export function parseShared(text: string, allowed: ReadonlySet<string>): { rows: Shared[]; error: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { rows: [], error: `${sharedFile} is not valid JSON: ${(error as Error).message}` };
  }
  const list = Array.isArray(parsed) ? parsed : parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { commands?: unknown }).commands) ? (parsed as { commands: unknown[] }).commands : null;
  if (list === null) return { rows: [], error: `The page reads only its own format of ${sharedFile}: a JSON list of commands.` };
  const rows = list.map((item): Shared => {
    const hash = hashOf(item);
    const raw = item !== null && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const command = CustomCommand.safeParse({ ...blank, ...raw, id: `${sharedPrefix}${hash}`, scope: 'repo' });
    return { hash, name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : 'A command with no name', allowed: allowed.has(hash), command: command.success ? command.data : null };
  });
  return { rows, error: rows.length > 0 && rows.every((row) => row.command === null) ? `The page reads only its own format of ${sharedFile}, and it cannot read these commands.` : null };
}

export function stepOf(command: Command, values: Readonly<Record<string, string>>, bash: () => Promise<string>): Promise<Step> | Step {
  if (command.kind === 'bash') return bash().then((program) => ({ program, args: bashArgs(command.script, values) }));
  const program = expandValues(command.program.trim(), values);
  const { args, unknown } = argsOf(command.args, values);
  const missing = [...new Set([...program.unknown, ...unknown])];
  if (missing.length > 0) throw new Error(`The command uses unknown values: ${missing.map((name) => `\${${name}}`).join(', ')}.`);
  if (program.text === '') throw new Error('The command has no program.');
  return { program: program.text, args };
}

export function urlOf(command: Command, values: Readonly<Record<string, string>>): string {
  const { text, unknown } = expandValues(command.url.trim(), values, urlValue);
  if (unknown.length > 0) throw new Error(`The link uses unknown values: ${unknown.map((name) => `\${${name}}`).join(', ')}.`);
  if (!/^https?:\/\//i.test(text)) throw new Error('A link must start with http:// or https://.');
  return text;
}

const shortRef = (full: string): string => full.replace(/^refs\/(heads|remotes|tags)\//, '');
const fileName = (file: string): string => file.split(/[\\/]/).pop() ?? file;

export function createCommands(git: GitServer): CommandsPart {
  const store = () => git.api.store;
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
  const read = async (folder: string, args: string[]): Promise<string | null> => {
    const result = await git.api.core.repos.read({ folder, args, kind: 'meta', wait: 'user' });
    return result.ok ? result.stdout.trim() : null;
  };
  const own = async (common: string): Promise<Command[]> => {
    const rows = await store().all<{ id: string; common: string | null; record: string }>('SELECT id, common, record FROM ext_git_commands WHERE common IS NULL OR common = ? ORDER BY position, id', [common]);
    return rows.flatMap((row) => {
      try {
        const parsed = CustomCommand.safeParse(JSON.parse(row.record));
        return parsed.success ? [{ ...parsed.data, id: row.id, scope: row.common === null ? ('all' as const) : ('repo' as const) }] : [];
      } catch {
        return [];
      }
    });
  };
  const shared = async (repo: string, common: string): Promise<{ rows: Shared[]; error: string | null }> => {
    let text: string;
    try {
      text = await fs.promises.readFile(path.join(folderOf(repo), sharedFile), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { rows: [], error: null };
      return { rows: [], error: `${sharedFile} could not be read: ${(error as Error).message}` };
    }
    const allowed = await store().all<{ hash: string }>('SELECT hash FROM ext_git_shared_commands WHERE common = ?', [common]);
    return parseShared(text, new Set(allowed.map((row) => row.hash)));
  };
  const changedAll = (): void => {
    for (const repo of git.repos.openIds()) git.api.changed('commands', repo);
  };

  let bashPath: string | null = null;
  const bash = async (folder: string): Promise<string> => {
    if (bashPath !== null) return bashPath;
    const exec = await read(folder, ['--exec-path']);
    if (exec === null) throw new Error('git did not say where it is, so Git Bash was not found.');
    const root = path.resolve(exec, '..', '..', '..');
    const found = [path.join(root, 'bin', 'bash.exe'), path.join(root, 'usr', 'bin', 'bash.exe')].find((file) => fs.existsSync(file));
    if (found === undefined) throw new Error(`Git Bash was not found next to git (${root}).`);
    bashPath = found;
    return found;
  };

  const valuesOf = async (folder: string, command: Command, target: Target, input: Readonly<Record<string, string>>): Promise<Record<string, string>> => {
    const values: Record<string, string> = {};
    for (const control of command.controls) values[control.name] = input[control.name] ?? (control.kind === 'check' ? '' : control.value);
    const ref = target.ref ?? null;
    if (ref !== null && ref.startsWith('-')) throw new Error(`"${ref}" is not a ref.`);
    const full = ref === null ? ((await read(folder, ['symbolic-ref', '-q', 'HEAD'])) ?? '') : ref.startsWith('refs/') ? ref : (await read(folder, ['rev-parse', '--symbolic-full-name', checked(Revision, ref)])) || ref;
    const sha = target.sha ?? (await read(folder, ['rev-parse', '--verify', '-q', '--end-of-options', `${full === '' ? 'HEAD' : full}^{commit}`])) ?? '';
    const file = target.file ?? '';
    return {
      ...values,
      repo: folder,
      'repo:name': path.basename(folder),
      sha,
      ref: full,
      'ref:short': shortRef(full),
      file,
      'file:name': file === '' ? '' : fileName(file),
      submodule: target.submodule ?? '',
    };
  };

  return {
    data: {
      commands: async (repo) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null) return null;
        const meta = await git.state.meta(folder);
        if ('error' in meta) return null;
        const common = path.resolve(meta.commonDir).toLowerCase();
        const [rows, found] = await Promise.all([own(common), shared(repo, common)]);
        return { rows, shared: found.rows, sharedError: found.error };
      },
    },
    actions: {
      commandSave: async ({ repo, command }) => {
        if (command.id.startsWith(sharedPrefix)) throw new Error('A shared command changes only in its file.');
        const common = command.scope === 'repo' ? await commonOf(repo) : null;
        const [last] = await store().all<{ position: number | null }>('SELECT MAX(position) AS position FROM ext_git_commands', []);
        const [was] = await store().all<{ position: number }>('SELECT position FROM ext_git_commands WHERE id = ?', [command.id]);
        await store().run('INSERT INTO ext_git_commands (id, common, position, record) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET common = excluded.common, record = excluded.record', [
          command.id,
          common,
          was?.position ?? (last?.position ?? -1) + 1,
          JSON.stringify(command),
        ]);
        changedAll();
        return null;
      },
      commandRemove: async ({ id }) => {
        await store().run('DELETE FROM ext_git_commands WHERE id = ?', [id]);
        changedAll();
        return null;
      },
      commandMove: async ({ repo, id, index }) => {
        const list = await own(await commonOf(repo));
        const from = list.findIndex((command) => command.id === id);
        if (from === -1) return null;
        const [moved] = list.splice(from, 1);
        if (moved === undefined) return null;
        list.splice(Math.min(index, list.length), 0, moved);
        for (const [position, command] of list.entries()) await store().run('INSERT INTO ext_git_commands (id, common, position, record) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET position = excluded.position', [command.id, null, position, JSON.stringify(command)]);
        changedAll();
        return null;
      },
      commandRun: async ({ repo, id, target, values }) => {
        const folder = folderOf(repo);
        const common = await commonOf(repo);
        let command: Command | undefined;
        if (id.startsWith(sharedPrefix)) {
          const found = (await shared(repo, common)).rows.find((row) => `${sharedPrefix}${row.hash}` === id);
          if (found?.command == null) {
            changedAll();
            throw new Error('The shared command changed or is gone. Open the menu again.');
          }
          if (!found.allowed) throw new Error('This shared command needs your yes before it runs.');
          command = found.command;
        } else command = (await own(common)).find((row) => row.id === id);
        if (command === undefined) throw new Error('The custom command is gone.');
        const all = await valuesOf(folder, command, target, values);
        if (command.kind === 'url') return { operation: null, url: urlOf(command, all) };
        const step = await stepOf(command, all, () => bash(folder));
        const start: Omit<GitOperationStart, 'folder'> = { kind: 'customCommand', title: command.name.split('/').pop() ?? command.name, steps: [step], network: false };
        if (command.refresh) return { ...(await git.queue.runOperation(repo, start)), url: null };
        return { operation: await git.api.core.repos.run({ ...start, folder }), url: null };
      },
      commandAllow: async ({ repo, hash }) => {
        await store().run('INSERT INTO ext_git_shared_commands (common, hash, allowed_at) VALUES (?, ?, ?) ON CONFLICT (common, hash) DO UPDATE SET allowed_at = excluded.allowed_at', [await commonOf(repo), hash, Date.now()]);
        changedAll();
        return null;
      },
    },
  };
}
