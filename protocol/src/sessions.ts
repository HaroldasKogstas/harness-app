import { isDrivePath } from './executables.ts';
import { resetTime } from './usage.ts';
import { clock } from './when.ts';

export const origins = ['app', 'cli', 'rider', 'harness'] as const;

export type Origin = (typeof origins)[number];

export const originOfEntrypoint = (entrypoint: string | null): Origin => (entrypoint === 'claude-desktop' ? 'app' : entrypoint === 'sdk-ts' ? 'harness' : 'cli');

export type Project = { path: string; name: string; folderGone: boolean; repo?: string };

export type SessionLink = { kind: 'fork'; source: string; forkPoint: string | null } | { kind: 'child'; parent: string };

export type StartedBy = { sessionId: string; device?: string; name?: string };

export type ListedSession = {
  sessionId: string;
  file: string;
  name: string | null;
  longName?: string;
  project: Project | null;
  folder: string | null;
  worktree: string | null;
  origin: Origin;
  device: string | null;
  created: number | null;
  lastActivity: number | null;
  length: number;
  link: SessionLink | null;
  startedBy?: StartedBy;
  imported?: ImportedRecord | null;
  incognito?: true;
};

export const starterOf = ({ startedBy, link }: Pick<ListedSession, 'startedBy' | 'link'>): StartedBy | null => startedBy ?? (link?.kind === 'child' ? { sessionId: link.parent } : null);

export type ProjectView = { collapsed: boolean; more: boolean; position?: number; fold?: boolean; opened?: boolean; group?: string };

export type ProjectGroup = { id: string; name: string; folded: boolean };

export type ImportFacts = {
  kind: 'bundle' | 'jsonl';
  sessionId: string;
  name: string | null;
  origin: Origin;
  device: string | null;
  link: SessionLink | null;
  engineVersion: string | null;
  cwd: string | null;
  size: number;
};

export type ImportPlan = ImportFacts & { file: string; folder: string | null; taken: boolean };

export type ImportedRecord = { at: number; file: string; resumeFailed: string | null; engineVersion: string | null };

export type SessionLinks = { link: SessionLink | null; forks: string[]; children: string[]; chain: string[]; newest: string };

export const registryStatuses = ['busy', 'idle', 'waiting', 'shell'] as const;

export type RegistryStatus = (typeof registryStatuses)[number];

export const registryWaits = ['permission prompt', 'input needed', 'sandbox request', 'worker request', 'dialog open', 'goal proposal'] as const;

export type RegistryWait = (typeof registryWaits)[number];

export type RegistryProcess = {
  pid: number;
  procStart: string | null;
  sessionId: string;
  kind: string | null;
  entrypoint: string | null;
  status: RegistryStatus | null;
  waitingFor: RegistryWait | null;
  statusUpdatedAt: number | null;
};

export type NeedsKind = 'permission' | 'question' | 'plan' | 'error' | 'cut-off';

export type SessionState = {
  state: 'needs-you' | 'running' | 'idle';
  needs: { kind: NeedsKind; detail: string | null } | null;
  tasks: boolean;
  busy: boolean;
  turnEnd: number | null;
  limitWait?: number;
  limitName?: string;
  unread?: boolean;
  completed?: boolean;
  lastViewed?: number | null;
  seenAt?: number | null;
  viewing?: boolean;
  waits?: boolean;
  waitRead?: boolean;
};

export const showsRunning = (state: SessionState | undefined): boolean => state?.state === 'running' || (state?.state === 'idle' && state.busy);

export const turnRuns = ({ state, needs }: Pick<SessionState, 'state' | 'needs'>): boolean => state === 'running' || (state === 'needs-you' && needs?.kind !== 'error' && needs?.kind !== 'cut-off');

export type SeenAction = 'read' | 'unread' | 'completed';

export type SessionFiles = { files: Array<{ path: string; size: number }>; size: number };

export type DeletePlan = { sessions: Array<SessionFiles & { sessionId: string; name: string | null; refused: string | null; warnings: string[] }>; count: number; size: number };

export type DeleteResult = { moved: string[]; kept: Array<{ sessionId: string; reason: string }>; size: number };

export type RewindTarget = { uuid: string; text: string; time: string | null; point: string | null; files: Array<{ path: string; added: number; removed: number }> };

export type RewindRestore = 'both' | 'conversation' | 'code';

export type SessionMarks = { pinned: boolean; unimportant: boolean; archived: boolean; muted?: boolean; position?: number };

export type ProjectMarks = { pinned: boolean; unimportant: boolean };

export type MarksView = { sessions: Record<string, SessionMarks>; projects: Record<string, ProjectMarks> };

export type MarkName = 'pinned' | 'unimportant' | 'archived' | 'muted';

export type MarkTarget = { session: string } | { project: string };

export type TurnStart = 'prompt' | 'command' | 'task' | 'handback' | 'message' | 'monitor' | 'scheduled' | 'other' | 'unknown';

export type LiveEvent =
  | { type: 'prompt'; sessionId: string; at: number; text: string; key?: string }
  | { type: 'wait'; sessionId: string; at: number; kind: 'permission' | 'question' | 'plan'; text: string; target?: string }
  | { type: 'wait-end'; sessionId: string; at: number; outcome: string | null; target?: string }
  | { type: 'finished'; sessionId: string; at: number; text: string; tasks: number; start: TurnStart; key?: string; target?: string }
  | { type: 'error'; sessionId: string; at: number; text: string; key?: string };

export type SessionStateEvent = { type: 'session-state'; sessionId: string; state: SessionState } | { type: 'turn-finished'; sessionId: string; at: number };

export type SessionListEvent =
  | { type: 'session-added'; session: ListedSession }
  | { type: 'session-changed'; session: ListedSession }
  | { type: 'session-removed'; sessionId: string };

export type Elsewhere = { program: 'app' | 'cli'; status: RegistryStatus | null; waitingFor: RegistryWait | null };

export type GuardedAction = 'rename' | 'rewind' | 'move-to-terminal' | 'delete' | 'engine';

export type GuardAnswer = { on: true } | { on: false; reason: string };

export function sessionGuard(elsewhere: Elsewhere | null, terminal: boolean, cannotResume: string | null = null): (action: GuardedAction) => GuardAnswer {
  const reason = elsewhere !== null ? (elsewhere.program === 'app' ? 'The Claude app has this Session open' : 'A CLI has this Session open') : terminal ? 'The Session runs in the terminal pane' : null;
  return (action) => (reason !== null ? { on: false, reason } : cannotResume !== null && (action === 'engine' || action === 'rewind' || action === 'move-to-terminal') ? { on: false, reason: 'This imported Session cannot resume here' } : { on: true });
}

export type KeepGoingView = { next: number | null; limit: string | null; blocked: string | null };

export type AdminView = { state: 'planned' | 'asking' | 'on' | 'ended'; since: number; by?: string | undefined; last?: { command: string; at: number; ended: number | null } | undefined };

export function adminText(view: AdminView | undefined, planned = false, place: string | null = null): string {
  const screen = place === null ? '' : ` on the screen of ${place}`;
  const from = view?.by === undefined ? '' : ` ${view.by} turned it on.`;
  if (view === undefined) return `Admin mode is off. Click, and the agent of this Session can run commands as administrator${place === null ? '' : ` on ${place}`}. Windows asks ${place === null ? 'you one time. An agent on another PC of yours can use it too, while Admin mode is on there.' : `one time${screen}, and only a person there can answer.`}`;
  if (view.state === 'asking') return `Admin mode waits for Windows: answer the question of Windows${screen} with Yes. Click to stop the wait.`;
  if (view.state === 'ended') return `Admin mode lost its administrator rights: its helper ended, because the PC restarted or the Harness was off for more than 10 minutes. Click, and Windows asks you again${screen}.`;
  return `${planned ? 'Admin mode starts with this Session: its agent' : 'Admin mode is on: the agent of this Session'} can run commands with administrator rights${place === null ? '' : ` on ${place}`}.${from} Click to turn it off.`;
}

export const adminLine = (place: string): string => `Windows asks for administrator rights. Approve it on the screen of ${place}.`;

export const adminPlanLine = (place: string): string => `Admin mode starts with this Session. Windows asks when you send, and you approve it on the screen of ${place}.`;

export function keepGoingText(view: KeepGoingView | undefined): string {
  if (view === undefined) return 'Keep going is off.';
  if (view.blocked !== null) return `Keep going is on and waits: ${view.blocked}.`;
  if (view.next === null) return 'Keep going is on. The Session works now.';
  if (view.limit !== null) return `Keep going is on and waits for the reset of the ${view.limit}. The next keep-going Prompt comes ${resetTime(view.next, Date.now())}.`;
  return `Keep going is on. The next keep-going Prompt comes at ${clock(view.next)}.`;
}

export type MoveTarget = { folder: string; name: string } | { error: string };

export function findMoveTarget(value: string, projects: readonly { path: string; name: string }[]): MoveTarget {
  const text = value.trim().replace(/^"(.*)"$/, '$1');
  if (isDrivePath(text)) return { folder: text, name: projects.find((project) => project.path.toLowerCase() === text.toLowerCase())?.name ?? text };
  const wanted = text.toLowerCase();
  const whole = projects.filter((project) => project.name.toLowerCase() === wanted);
  const fits = whole.length > 0 ? whole : projects.filter((project) => project.name.toLowerCase().includes(wanted));
  const [only] = fits;
  if (fits.length === 1 && only !== undefined) return { folder: only.path, name: only.name };
  if (fits.length === 0) return { error: `No Project has the name ${text}. Type the name of a Project of the Sidebar, or a folder path.` };
  const names = fits.map((project) => (fits.filter((other) => other.name === project.name).length > 1 ? `${project.name} (${project.path})` : project.name));
  return { error: `More than one Project fits ${text}: ${names.join(', ')}. Type more of the name, or the folder path.` };
}
