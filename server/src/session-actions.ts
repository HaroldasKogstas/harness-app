import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ClientMessage } from '@harness/protocol';
import { defaultClaudeFolder } from '@harness/protocol/config';
import { childEnvironment } from '@harness/protocol/environment';
import { isDrivePath, isRemotePath, showsInExplorer } from '@harness/protocol/executables';
import type { ExplorerRequest, ProgramRequest } from '@harness/protocol/programs';
import type { ListedSession } from '@harness/protocol/sessions';

export type Command = { command: string; args: string[] };

export type ShowExplorer = (request: ExplorerRequest) => Promise<string | null>;

export type PathAction = Extract<ClientMessage, { type: 'path-action' }>['action'];

export type SessionActions = {
  openInApp(sessionId: string): Promise<string | null>;
  showInExplorer(sessionId: string, show?: ShowExplorer): Promise<string | null>;
  openInEditor(file: string, line: number | null): Promise<string | null>;
  showPath(target: string, show?: ShowExplorer): Promise<string | null>;
  openPath(target: string, show?: ShowExplorer): Promise<string | null>;
  openShared(action: PathAction, target: { path: string; real: string; folder: boolean }, line: number | null, show?: ShowExplorer): Promise<string | null>;
  showProject(project: string, show?: ShowExplorer): Promise<string | null>;
};

const remote = 'The Harness never opens a network or device path.';

function refusalOf(target: string): string | null {
  if (isRemotePath(target)) return remote;
  if (!isDrivePath(target) || /["\u0000-\u001f]/.test(target)) return `The Harness opens only a full local path with no quote: ${target}`;
  return fs.existsSync(target) ? null : `This path is not there: ${target}`;
}

const plainPath = (target: string): string => path.win32.normalize(target).replace(/(?<=[^:\\])\\+$/, '');

function isPlainFolder(target: string): boolean {
  try {
    const stat = fs.lstatSync(target);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function commaFreeFolder(target: string): string {
  let folder = path.win32.dirname(plainPath(target));
  while (folder.includes(',')) folder = path.win32.dirname(folder);
  return folder;
}

function realPathOf(target: string): string {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return '';
  }
}

export type StartProgram = (request: ProgramRequest) => Promise<string | null>;

export function programOf(command: Command, args: string[], options: Omit<ProgramRequest, 'command' | 'args'>): ProgramRequest {
  return { command: command.command, args: [...command.args, ...args], ...options };
}

export function createSessionActions(options: {
  claude: Command;
  explorer: Command;
  rider(): Command | null;
  sessions: { list(): readonly ListedSession[]; get(sessionId: string): ListedSession | undefined };
  processEnv: Record<string, string | undefined>;
  claudeFolder: string;
  start: StartProgram;
}): SessionActions {
  const find = (sessionId: string): ListedSession | undefined => options.sessions.get(sessionId);
  const missing = (sessionId: string): string => `The Session ${sessionId} is not in the Session list.`;
  const plainEnv = (): Record<string, string> => Object.fromEntries(Object.entries(options.processEnv).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const run = (command: Command, args: string[], request: Omit<ProgramRequest, 'command' | 'args'>): Promise<string | null> => options.start(programOf(command, args, request));
  const explore = (request: ExplorerRequest, show: ShowExplorer | undefined): Promise<string | null> => {
    if (show !== undefined) return show(request);
    if (request.mode === 'folder') return run(options.explorer, [request.path], { env: plainEnv(), label: 'Explorer', checkCode: false, shown: true });
    return run(options.explorer, [`/select,"${request.path}"`], { env: plainEnv(), label: 'Explorer', checkCode: false, verbatim: true, shown: true });
  };
  const select = (target: string, show: ShowExplorer | undefined): Promise<string | null> => explore(target.includes(',') ? { mode: 'folder', path: commaFreeFolder(target) } : { mode: 'select', path: plainPath(target) }, show);
  const openInEditor = async (file: string, line: number | null): Promise<string | null> => {
    const rider = options.rider();
    if (rider === null) return 'No rider64.exe found. Set the Rider path in the General section of the Settings page.';
    return run(rider, [...(line === null ? [] : ['--line', String(line)]), file], { env: plainEnv(), label: 'Rider', checkCode: false });
  };
  return {
    async openInApp(sessionId) {
      const session = find(sessionId);
      if (session === undefined) return missing(sessionId);
      const env = childEnvironment(options.processEnv, { claudeFolder: options.claudeFolder, defaultClaudeFolder: defaultClaudeFolder(), named: {} });
      return run(options.claude, ['--desktop', '--resume', sessionId], { cwd: session.folder ?? undefined, env, label: 'claude --desktop', checkCode: true });
    },
    async showInExplorer(sessionId, show) {
      const session = find(sessionId);
      if (session === undefined) return missing(sessionId);
      return select(session.file, show);
    },
    openInEditor,
    async openPath(target, show) {
      const refused = refusalOf(target);
      if (refused !== null) return refused;
      if (!target.includes(',') && isPlainFolder(target)) return explore({ mode: 'folder', path: plainPath(target) }, show);
      return target.includes(',') || showsInExplorer(target) || showsInExplorer(realPathOf(target)) ? select(target, show) : run(options.explorer, [path.win32.normalize(target)], { env: plainEnv(), label: 'Explorer', checkCode: false, shown: true });
    },
    async openShared(action, { path: target, real, folder }, line, show) {
      const shown = isDrivePath(target) ? show : undefined;
      if (action === 'open-in-editor') return openInEditor(target, line);
      if (action === 'open' && folder && !target.includes(',')) return explore({ mode: 'folder', path: plainPath(target) }, shown);
      return action === 'show-in-explorer' || target.includes(',') || showsInExplorer(target) || showsInExplorer(real) ? select(target, shown) : run(options.explorer, [path.win32.normalize(target)], { env: plainEnv(), label: 'Explorer', checkCode: false, shown: true });
    },
    async showPath(target, show) {
      return refusalOf(target) ?? select(target, show);
    },
    async showProject(project, show) {
      if (!options.sessions.list().some((session) => session.project?.path === project)) return `The Project ${project} is not in the Session list.`;
      if (!fs.existsSync(project)) return `This folder is gone: ${project}`;
      return explore({ mode: 'folder', path: project }, show);
    },
  };
}
