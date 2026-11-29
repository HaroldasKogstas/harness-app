import { useEffect, useRef } from 'react';
import type { GitOperationView, MenuEntry, z } from '@harness/extension-api';
import type { Commands, CommandTargetKind, CustomCommand, DiffSpec, FlowState, RepoSettings, SharedCommand } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm } from '../confirm.tsx';
import { openDialog } from '../dialog/host.tsx';
import { plans4 } from '../dialog/plans.ts';
import { waitTexts } from '../dialog/texts.ts';
import { openFlowDialog, openLeanDialog } from '../flow/actions.tsx';
import { openGitignoreTemplates, openRepoSettings } from '../repo-settings/actions.tsx';
import { CommandEditor } from './Editor.tsx';
import { OutputDialog, RunDialog } from './RunDialog.tsx';

export type CommandTarget = { kind: z.infer<typeof CommandTargetKind>; sha?: string; ref?: string; file?: string; submodule?: string };

type Command = z.infer<typeof CustomCommand>;
type Shared = z.infer<typeof SharedCommand>;
type Tool = { name: string; program: string; args: string };

export const cache = {
  commands: new Map<string, z.infer<typeof Commands>>(),
  flow: new Map<string, z.infer<typeof FlowState>>(),
  settings: new Map<string, z.infer<typeof RepoSettings>>(),
  tools: [] as readonly Tool[],
};

const targetNames: Record<CommandTarget['kind'], string> = { repo: 'repository', commit: 'commit', branch: 'branch', tag: 'tag', file: 'file', submodule: 'submodule' };

export function describeCommand(command: Command): string {
  if (command.kind === 'url') return command.url;
  if (command.kind === 'bash') return `bash: ${command.script}`;
  return `${command.program} ${command.args}`.trim();
}

async function execute(region: RegionProps, command: Command, target: CommandTarget, values: Record<string, string>): Promise<GitOperationView | null> {
  const { api, page } = region;
  if (page.repo === null) return null;
  const { kind: _kind, ...rest } = target;
  const result = await api.call('commandRun', { repo: page.repo, id: command.id, target: rest, values });
  if (result.url !== null) {
    window.open(result.url, '_blank');
    return null;
  }
  const operation = result.operation;
  if (operation === null) return null;
  const show = (): void => {
    openDialog((close) => <OutputDialog api={api} view={operation} onClose={close} />);
  };
  if (operation.state === 'done' && command.showOutput) show();
  return operation;
}

export async function runCustomCommand(region: RegionProps, command: Command, target: CommandTarget, shared: Shared | null = null): Promise<void> {
  const { api, page } = region;
  if (page.repo === null) return;
  if (shared !== null && !shared.allowed) {
    if (!(await confirm(plans4.allowCommand(command.name, describeCommand(command))))) return;
    await api.call('commandAllow', { repo: page.repo, hash: shared.hash });
  }
  if (command.controls.length > 0) {
    openDialog((close) => <RunDialog region={region} command={command} onRun={(values) => execute(region, command, target, values)} onClose={close} />);
    return;
  }
  try {
    await execute(region, command, target, {});
  } catch (error) {
    api.notice(`${command.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type Item = { command: Command; shared: Shared | null };

export const menuLabel = (name: string): string =>
  name
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' › ');

function entries(items: readonly Item[], run: (item: Item) => void): MenuEntry[] {
  return items.map((item) => ({ id: item.command.id, label: `${menuLabel(item.command.name)}${item.shared !== null && !item.shared.allowed ? ' (shared)' : ''}`, run: () => run(item) }));
}

export function commandsFor(repo: string, kind: CommandTarget['kind']): Item[] {
  const data = cache.commands.get(repo);
  if (data === undefined) return [];
  return [
    ...data.rows.filter((command) => command.target === kind).map((command) => ({ command, shared: null })),
    ...data.shared.flatMap((row) => (row.command !== null && row.command.target === kind ? [{ command: row.command, shared: row }] : [])),
  ];
}

export function customCommandsMenu(region: RegionProps, target: CommandTarget): MenuEntry[][] {
  const repo = region.page.repo;
  if (repo === null) return [];
  const items = entries(commandsFor(repo, target.kind), (item) => void runCustomCommand(region, item.command, target, item.shared));
  return [
    [
      {
        id: 'custom-commands',
        label: 'Custom commands',
        items: [...items, ...(items.length === 0 ? [{ id: 'none', label: `No commands for a ${targetNames[target.kind]}`, off: 'Add one with Configure' }] : []), { id: 'configure', label: 'Configure custom commands…', run: () => openCommandEditor(region) }],
      },
    ],
  ];
}

export function quickLaunchCommands(region: RegionProps): Array<{ id: string; label: string; run(): void }> {
  const repo = region.page.repo;
  if (repo === null) return [];
  return commandsFor(repo, 'repo').map((item) => ({ id: item.command.id, label: menuLabel(item.command.name), run: () => void runCustomCommand(region, item.command, { kind: 'repo' }, item.shared) }));
}

export function openCommandEditor(region: RegionProps): void {
  if (region.page.repo === null) return;
  openDialog((close) => <CommandEditor region={region} onClose={close} />);
}

export async function runDiffTool(api: GitUi, repo: string, spec: z.infer<typeof DiffSpec>, path: string, oldPath?: string | null, name?: string): Promise<void> {
  const tool = name === undefined ? cache.tools[0] : cache.tools.find((item) => item.name === name);
  if (tool === undefined) {
    api.notice('No external diff tool is set. Add one in the Git section of the Settings page.', [{ label: 'Open the settings', run: () => api.openSettings('git') }]);
    return;
  }
  const running = api.call('toolRun', { repo, tool: tool.name, spec, path, oldPath: oldPath ?? null });
  api.notice(waitTexts.tool, [], running);
  const { error } = await running;
  if (error !== null) api.notice(`${tool.name}: ${error}`);
}

export async function openInDiffTool(region: RegionProps, spec: z.infer<typeof DiffSpec>, path: string, oldPath?: string | null, name?: string): Promise<void> {
  if (region.page.repo === null) return;
  await runDiffTool(region.api, region.page.repo, spec, path, oldPath, name);
}

export const diffToolNames = (): string[] => cache.tools.map((tool) => tool.name);

export function CommandsHost(region: RegionProps) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const commands = api.useData('commands', repo);
  const flow = api.useData('flowState', repo);
  const settings = api.useData('repoSettings', repo);
  cache.tools = api.useSetting('externalDiffTools');
  if (commands != null) cache.commands.set(repo, commands);
  if (flow != null) cache.flow.set(repo, flow);
  if (settings != null) cache.settings.set(repo, settings);
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => {
    const open = (): boolean => latest.current.page.repo !== null;
    const offs = [
      registerCommand('custom-commands', { when: open, run: () => openCommandEditor(latest.current) }),
      registerCommand('git-flow', { when: open, run: () => openFlowDialog(latest.current) }),
      registerCommand('lean-branching', { when: open, run: () => openLeanDialog(latest.current, 'start') }),
      registerCommand('repository-settings', { when: open, run: () => openRepoSettings(latest.current) }),
      registerCommand('gitignore-template', { when: open, run: () => openGitignoreTemplates(latest.current) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
  return null;
}
