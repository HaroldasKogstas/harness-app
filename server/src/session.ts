import type { ContextDetail, FinishedTask, McpServerView, TaskKind, TaskList } from '@harness/extension-api';

const taskKind = (type: string | undefined): TaskKind =>
  type === undefined ? 'task' : type.includes('bash') || type.includes('shell') ? 'shell' : type.includes('agent') ? 'agent' : type.includes('workflow') ? 'workflow' : type.includes('monitor') ? 'monitor' : type.includes('loop') ? 'loop' : 'task';

const taskOutputBytes = 8192;
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  query,
  type AccountInfo,
  type McpSdkServerConfigWithInstance,
  type ModelInfo,
  type PermissionMode,
  type ElicitationRequest,
  type ElicitationResult,
  type UserDialogRequest,
  type UserDialogResult,
  type PermissionResult,
  type PermissionUpdate,
  type Options,
  type Query,
  type RewindFilesResult,
  type SDKMessage,
  type SDKUserMessage,
  type SpawnedProcess,
  type SpawnOptions,
} from '@anthropic-ai/claude-agent-sdk/core';
import { applySessionEvent, emptySession, type SessionEvent, type SessionView } from '@harness/protocol';
import type { ChatLive, SendingPrompt } from '@harness/protocol/chat';
import { joinLive, liveOf, nextLive, startLive, type LiveState } from './chat/live-turn.ts';
import { draftText, fileKind, isShell, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { mentionText } from '@harness/protocol/mentions';
import { incognitoOver } from '@harness/protocol/incognito';
import { isKeepWarmPing } from '@harness/protocol/keep-warm';
import { plainMarkdown } from '@harness/protocol/plain';
import { permissionModes, signInStep, type LaunchChange, type LaunchOptions } from '@harness/protocol/launch';
import type { FormField, PendingWait, WaitAnswer, WaitQuestion } from '@harness/protocol/waits';
import type { ContextUsage } from './context.ts';
import type { CompactWindow } from '@harness/protocol/compact';
import { compactFlag } from './compact-windows.ts';
import type { Grants } from './grants.ts';
import type { SentPrompts } from './sent-prompts.ts';
import { joined } from './queues.ts';
import type { ShellMessage } from './shells.ts';
import type { TurnRecords } from './turn-records.ts';
import type { SlashCommand } from '@harness/protocol/slash';
import { toolWaitKind, type HarnessStateInput, type WaitKind } from './states/session-states.ts';
import { callEach } from './listeners.ts';
import { apiErrorText } from './transcript/rules.ts';
import { limitHitOf } from './usage/limits.ts';
import { targetOf, waitText } from './wait-text.ts';
import { harnessServerName } from './agent-tools.ts';
import { noSideQuestions } from '@harness/protocol/side-chat';
import { agentOrigin, readAgentMessage } from '@harness/protocol/agent-message';
import { withNote } from '@harness/protocol/directives';
import { SideRefused, type SideAnswer, type SidePair } from './side-chat.ts';

export type DialogChange = { kind: 'reload' } | { kind: 'mcp'; server: string } | { kind: 'login' };

export type SessionLaunch = Partial<Omit<LaunchOptions, 'cwd'>>;

const pictureTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function contentOf(text: string, parts: readonly DraftPart[]): string | Array<Record<string, unknown>> {
  const files = parts.filter((part): part is FilePart => part.kind === 'file');
  if (files.length === 0) return text;
  const slash = (file: string): string => file.replaceAll('\\', '/');
  const shown = new Set<FilePart>();
  const images = files.filter((file) => pictureTypes.has(file.mime)).flatMap((file) => {
    try {
      const data = fs.readFileSync(file.path).toString('base64');
      shown.add(file);
      return [{ type: 'image', source: { type: 'base64', media_type: file.mime, data } }];
    } catch {
      return [];
    }
  });
  const named = files.filter((file) => !shown.has(file)).map((file) => (fileKind(file) === 'audio' ? slash(file.path) : mentionText(slash(file.path))));
  const body = [text, named.join(' ')].filter((item) => item !== '').join('\n\n');
  return images.length === 0 ? body : [...images, ...(body === '' ? [] : [{ type: 'text', text: body }])];
}

export type SessionOptions = {
  enginePath: string;
  cwd: string;
  launch?: SessionLaunch;
  sentPrompts: Pick<SentPrompts, 'record' | 'takenBack'>;
  grants: Pick<Grants, 'add'>;
  spawn: (options: SpawnOptions, sessionId: string, attach?: boolean, cut?: () => boolean) => SpawnedProcess;
  id?: string;
  incognito?: { env: Record<string, string>; over: boolean };
  attach?: string;
  onLaunchChange?: (sessionId: string, change: LaunchChange) => void;
  attachIdle?: boolean;
  lostPrompt?: () => { parts: DraftPart[] } | null;
  askedAt?: (sessionId: string, toolUseId: string) => string | null;
  mcpOff?: () => string[];
  taskStart?: (sessionId: string, taskId: string) => number;
  onTasks?: (sessionId: string) => void;
  resume?: string;
  hasTranscript?: (sessionId: string) => boolean;
  resumeAt?: string;
  cut?: number;
  allowedTools?: string[];
  appendSystemPrompt?: string;
  subagentLimit?: number;
  plugin?: string;
  newestFile?: string;
  tools?: { server: (sessionId: string) => McpSdkServerConfigWithInstance; quiet: readonly string[] };
  records: Pick<TurnRecords, 'start' | 'tool' | 'end'>;
  onCut: (sessionId: string) => void;
  onGone?: (sessionId: string) => void;
  onWritesLost?: (sessionId: string, transcript: boolean) => void;
  lastWords?: (sessionId: string) => Promise<string | null>;
  onStuck?: (sessionId: string) => void;
  goneHint?: (sessionId: string) => string;
  stuckMs?: number;
  onLeft?: (sessionId: string, messages: readonly ShellMessage[]) => void;
  onTurnEdge: (sessionId: string, edge: 'tools' | 'end') => void;
  onCommands?: (commands: readonly SlashCommand[], cwd: string) => void;
  onAccount?: (account: AccountInfo) => void;
  onModels?: (models: readonly ModelInfo[]) => void;
  onModel?: (sessionId: string, model: string) => void;
  onContextUsage?: (sessionId: string, usage: ContextUsage) => void;
  compactWindow?: (sessionId: string) => CompactWindow;
  attachCompact?: CompactWindow;
  onStart: (sessionId: string) => void;
  onRateLimit: (info: unknown, sessionId: string) => void;
  onMessage?: (sessionId: string, message: SDKMessage) => void;
  states: (sessionId: string) => HarnessStateInput;
  onShell?: (sessionId: string, command: string, cwd: string) => void;
  promptNote?: (sessionId: string, text: string) => string | null;
  toolTarget?: (tool: string, input: Record<string, unknown>) => string | null;
};

export type Session = {
  id: string;
  view(): SessionView;
  nextMode(): string | undefined;
  send(parts: readonly DraftPart[], from?: 'harness' | 'steer', id?: string): boolean;
  sending(): SendingPrompt[];
  queue(uuid: string, parts: readonly DraftPart[], priority: 'next' | 'now'): boolean;
  append(messages: readonly ShellMessage[]): void;
  cancel(uuid: string): void;
  interrupt(): void;
  answer(id: string, answer: WaitAnswer): boolean;
  mode(mode: PermissionMode): void;
  change(change: SessionLaunch): Promise<string | null>;
  compactStart(): CompactWindow | null;
  usage(): Promise<ContextUsage | null>;
  busy(): boolean;
  asking(): boolean;
  hold(): 'turn' | 'task' | null;
  untaken(): DraftPart[];
  takeUntaken(): DraftPart[];
  generateTitle(description: string): void;
  rewindFiles(promptUuid: string): Promise<RewindFilesResult>;
  askSide(question: string, history: readonly SidePair[], signal: AbortSignal): Promise<SideAnswer>;
  remoteControl(enabled: boolean, name?: string): Promise<string | null>;
  live(): ChatLive | null;
  onLive(listener: () => void): () => void;
  subscribe(listener: (event: SessionEvent) => void): () => void;
  afterDialog(change: DialogChange): Promise<void>;
  contextDetail(): Promise<ContextDetail | null>;
  mcp(): Promise<McpServerView[] | null>;
  tasks(): TaskList | null;
  stopTask(taskId: string): Promise<void>;
  taskOutput(taskId: string): Promise<string>;
  mcpReconnect(name: string): Promise<void>;
  mcpToggle(name: string, enabled: boolean): Promise<void>;
  close(requested?: boolean): Promise<void>;
};

export const engineSources = (plugin: string | undefined): Pick<Options, 'plugins' | 'pluginDelivery' | 'settingSources'> => ({
  ...(plugin === undefined ? {} : { plugins: [{ type: 'local', path: plugin }], pluginDelivery: 'initialize' }),
  settingSources: ['user', 'project', 'local'],
});

export function untoldOf(message: unknown): string | null {
  const { type, subtype, state, command_uuid: command, message_uuid: held } = message as Record<string, unknown>;
  if (type === 'command_lifecycle' && state === 'refused') return typeof command === 'string' ? command : null;
  return type === 'system' && subtype === 'peer_message_hold' && (state === 'held' || state === 'dropped') && typeof held === 'string' ? held : null;
}

export const stuckMs = 10_000;

export const judgeMs = 30_000;
const sentMs = 1500;

export const wakeMs = 60_000;

const uncheckedReason = 'Auto mode could not check this call, so it asks you. An allow is for this call only.';

type SideAsker = { askSideQuestion?(question: string, options: { history?: SidePair[]; signal?: AbortSignal }): Promise<SideAnswer> };

type ControlRequester = { request?(request: Record<string, unknown>): Promise<{ response?: unknown }> };

const firstLine = (value: string): string => value.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

function outcomeOf(wait: PendingWait, answer: WaitAnswer): string {
  if (answer === 'deny' || (typeof answer === 'object' && 'text' in answer)) return 'Denied';
  if (wait.kind === 'plan' || wait.kind === 'goal') return 'Approved';
  return wait.kind === 'permission' ? 'Allowed' : 'Answered';
}

export function resultText(message: { result?: string; errors?: string[] }): string {
  const lines = message.errors === undefined ? [message.result ?? ''] : message.errors;
  return lines.map((line) => firstLine(apiErrorText(line))).find((line) => line !== '' && !line.startsWith('[ede_diagnostic]')) ?? (lines.some((line) => line.trim() !== '') ? 'Claude Code stopped the Turn and gave no reason.' : '');
}

type Pending = { wait: PendingWait; card: { kind: WaitKind; detail: string }; answer(answer: WaitAnswer): void };

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function questionsOf(input: Record<string, unknown>): WaitQuestion[] {
  return (Array.isArray(input.questions) ? input.questions : []).map((item) => {
    const question = record(item);
    const options = (Array.isArray(question.options) ? question.options : []).map(record).map((option) => ({ label: text(option.label), description: text(option.description), ...(text(option.preview).trim() === '' ? {} : { preview: text(option.preview) }) }));
    return { question: text(question.question), header: text(question.header), options, multiSelect: question.multiSelect === true };
  });
}

function planOf(input: Record<string, unknown>, fallback: string): string {
  if (text(input.plan).trim() !== '') return text(input.plan);
  try {
    return fs.readFileSync(text(input.planFilePath), 'utf8');
  } catch {
    return fallback;
  }
}

function fieldsOf(schema: Record<string, unknown> | undefined, order: readonly string[] = []): FormField[] {
  const properties = record(schema?.properties);
  const required = Array.isArray(schema?.required) ? schema.required : [];
  const names = [...new Set([...order, ...Object.keys(properties)])].filter((name) => name in properties);
  return names.map((name) => {
    const property = record(properties[name]);
    const choices = Array.isArray(property.enum) ? property.enum.map(String) : [];
    const type = choices.length > 0 ? 'choice' : property.type === 'boolean' ? 'boolean' : property.type === 'number' || property.type === 'integer' ? 'number' : 'text';
    return { name, title: text(property.title) || name, description: text(property.description) || null, type, choices, required: required.includes(name) };
  });
}

function loginProblem(account: AccountInfo): string | null {
  if (account.apiKeySource !== undefined && account.apiKeySource !== 'none') {
    return `Claude Code uses an API key (${account.apiKeySource}), not your Claude plan. ${signInStep}`;
  }
  if (!account.subscriptionType) return `You are not signed in to your Claude plan. ${signInStep}`;
  return null;
}

const kinds = new Set<unknown>(['used', 'free', 'buffer', 'deferred']);

function rowsOf<T>(value: unknown, row: (item: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const found = typeof item === 'object' && item !== null ? row(item as Record<string, unknown>) : null;
    return found === null ? [] : [found];
  });
}

export function toolUseTime(text: string, toolUseId: string): string | null {
  const key = `"id":"${toolUseId}"`;
  for (const raw of text.split('\n').reverse()) {
    if (!raw.includes(key)) continue;
    try {
      const line = JSON.parse(raw) as { type?: unknown; timestamp?: unknown };
      if (line.type === 'assistant' && typeof line.timestamp === 'string') return line.timestamp;
    } catch {}
  }
  return null;
}

export function hasTranscript(claudeFolder: string, sessionId: string): boolean {
  const projects = path.join(claudeFolder, 'projects');
  try {
    return fs.readdirSync(projects).some((folder) => fs.existsSync(path.join(projects, folder, `${sessionId}.jsonl`)));
  } catch {
    return false;
  }
}

export function createSession(options: SessionOptions): Session {
  const sessionId = options.attach ?? options.resume ?? options.id ?? randomUUID();
  const untaken = new Map<string, { parts: readonly DraftPart[]; back: boolean }>();
  const appended = new Map<string, ShellMessage>();
  const openCalls = new Set<string>();
  const sending = new Map<string, SendingPrompt>();
  let lastMessage: string | undefined;
  let directories = options.launch?.additionalDirectories ?? [];
  const quiet = (call: Promise<unknown> | undefined): void => void call?.catch(() => {});
  const storeLaunch = (change: LaunchChange): void => options.onLaunchChange?.(sessionId, change);
  let tasks = 0;
  const state = options.states(sessionId);
  let limitHit = false;
  let interrupted = false;
  let turn = 0;
  const listeners = new Set<(event: SessionEvent) => void>();
  const liveListeners = new Set<() => void>();
  let live: LiveState | null = null;
  const prompts: SDKUserMessage[] = [];
  let view = emptySession;
  const held: ShellMessage[] = [];
  let open = false;
  let opened: () => void = () => {};
  const ready = new Promise<void>((resolve) => (opened = resolve));
  const readyMs = 30_000;
  const goneMs = 1000;
  let ended = false;
  let wake: (() => void) | undefined;
  let engine: Query | undefined;
  let reading: Promise<void> = Promise.resolve();
  let started: CompactWindow | null = null;
  let asking = 0;
  let judged = options.attach === undefined;
  const attachedAt = Date.now();
  let engineRunning = false;
  let wakeUntil = 0;
  let steeredUntil = 0;
  let agentTurn: string | null = null;
  const taskFacts = new Map<string, { kind: TaskKind; name: string; lastTool: string | null; summary: string | null; toolUseId?: string }>();
  let runningTasks: string[] = [];
  let finishedTasks: FinishedTask[] = [];
  let running: Promise<void> | undefined;
  const pending = new Map<string, Pending>();
  let spawned: SpawnedProcess | undefined;
  let cut = true;
  let startMode: PermissionMode | undefined = options.launch?.permissionMode ?? undefined;

  function emit(message: SessionEvent): void {
    view = applySessionEvent(view, message);
    callEach(listeners, [message]);
  }

  function reported(mode: string): void {
    if (view.mode !== mode && (permissionModes as readonly string[]).includes(mode)) emit({ type: 'mode', mode });
  }

  function asked(mode: PermissionMode): void {
    startMode = mode;
    reported(mode);
  }

  function busy(): boolean {
    return view.state === 'running' || pending.size > 0 || tasks > 0;
  }

  function end(): void {
    ended = true;
    cut = busy();
    setLive(null);
    const left = [...appended.values(), ...held.splice(0)];
    appended.clear();
    if (left.length > 0) options.onLeft?.(sessionId, left);
    wake?.();
    opened();
    engine?.close();
  }

  const untakenParts = (): DraftPart[] => joined([...untaken.values()].flatMap((item) => (item.back ? [item.parts] : [])), '\n');

  function stop(reason: string): void {
    if (view.state !== 'stopped') {
      emit({ type: 'stopped', reason });
      state.stopped('error', reason);
    }
    options.records.end(sessionId);
    settle(undefined, 0);
    end();
  }

  async function* input(): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      const prompt = open ? prompts.shift() : undefined;
      if (prompt !== undefined) {
        untaken.delete(prompt.uuid ?? '');
        appended.delete(prompt.uuid ?? '');
        yield prompt;
      }
      else if (ended) return;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  }

  function settle(ids: readonly string[] = [...sending.keys()], ms = sentMs): void {
    if (ids.length === 0) return;
    const drop = (): void => {
      for (const id of ids) sending.delete(id);
      callEach(liveListeners, []);
    };
    if (ms === 0) drop();
    else setTimeout(drop, ms).unref();
  }

  function setLive(next: LiveState | null): void {
    if (next === live) return;
    live = next;
    callEach(liveListeners, []);
  }

  function waitsChanged(): void {
    const waits = [...pending.values()].map((item) => item.wait);
    emit({ type: 'waits', waits });
    const first = waits[0];
    const waiting = first === undefined ? null : { kind: first.kind, text: first.kind === 'permission' ? (first.target ?? first.tool) : first.kind === 'question' ? (first.questions[0]?.question ?? '') : first.kind === 'form' ? first.message : first.kind === 'plan' ? (first.plan.split('\n')[0] ?? '') : first.goal };
    if (live !== null) setLive({ ...live, waiting });
  }

  function hold<T>(wait: PendingWait, card: Pending['card'], signal: AbortSignal, stopped: T, answer: (answer: WaitAnswer) => T): Promise<T> {
    return new Promise((resolve) => {
      const done = (result: T, outcome: string | null): void => {
        if (!pending.delete(wait.id)) return;
        state.answered(outcome, [...pending.values()][0]?.card, wait.id);
        waitsChanged();
        resolve(result);
      };
      pending.set(wait.id, { wait, card, answer: (given) => done(answer(given), outcomeOf(wait, given)) });
      waitsChanged();
      signal.addEventListener('abort', () => done(stopped, null), { once: true });
    });
  }

  function permission(tool: string, input: Record<string, unknown>, rules: PermissionUpdate[], given: WaitAnswer): PermissionResult {
    const answer = given === 'always' && options.incognito !== undefined ? 'session' : given;
    if (answer === 'deny' && toolWaitKind(tool) === 'plan') return { behavior: 'deny', message: 'The user wants to keep planning.' };
    if (answer === 'deny') {
      interrupted = true;
      return { behavior: 'deny', message: 'The user said no to this tool call.', interrupt: true };
    }
    if (answer === 'once') return { behavior: 'allow', updatedInput: input };
    if (answer === 'session' || answer === 'always') {
      const kept = answer === 'session' ? rules.map((rule) => ({ ...rule, destination: 'session' as const })) : rules;
      if (answer === 'session') {
        options.grants.add(sessionId, kept);
        const mode = kept.flatMap((rule) => (rule.type === 'setMode' ? [rule.mode] : [])).at(-1);
        const added = kept.flatMap((rule) => (rule.type === 'addDirectories' ? rule.directories : [])).filter((folder) => !directories.includes(folder));
        if (mode !== undefined) {
          storeLaunch({ permissionMode: mode });
          asked(mode);
        }
        if (added.length > 0) {
          directories = [...directories, ...added];
          storeLaunch({ additionalDirectories: directories });
        }
      }
      return { behavior: 'allow', updatedInput: input, updatedPermissions: kept };
    }
    if (answer === 'approve') return { behavior: 'allow', updatedInput: input };
    if ('approve' in answer) {
      if (answer.approve === 'clear') {
        interrupted = true;
        return { behavior: 'deny', message: 'The user approved the plan with a clear context.', interrupt: true };
      }
      const plan = answer.plan === undefined ? input : { ...input, plan: answer.plan };
      const mode = answer.approve === 'auto' ? 'acceptEdits' : 'default';
      storeLaunch({ permissionMode: mode });
      asked(mode);
      return { behavior: 'allow', updatedInput: plan, updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }] };
    }
    if ('answers' in answer && toolWaitKind(tool) === 'question') return { behavior: 'allow', updatedInput: { ...input, answers: answer.answers } };
    return { behavior: 'deny', message: 'text' in answer ? answer.text : 'The user did not answer.' };
  }

  function dialog(request: UserDialogRequest, requestId: string, signal: AbortSignal): Promise<UserDialogResult> {
    if (request.dialogKind !== 'goal_proposal') return Promise.resolve({ behavior: 'cancelled' });
    const goal = text(request.payload.condition);
    const card = { kind: 'plan' as const, detail: `Goal: ${goal}` };
    state.waiting(card.kind, card.detail);
    return hold<UserDialogResult>({ kind: 'goal', id: requestId, goal }, card, signal, { behavior: 'cancelled' }, (answer) => ({ behavior: 'completed', result: { approved: answer === 'approve', explicit: true } }));
  }

  function elicitation(request: ElicitationRequest, requestId: string, signal: AbortSignal): Promise<ElicitationResult> {
    const card = { kind: 'question' as const, detail: `${request.serverName}: ${request.message}` };
    state.waiting(card.kind, card.detail);
    const wait: PendingWait = { kind: 'form', id: requestId, server: request.serverName, message: request.message, fields: fieldsOf(request.requestedSchema), url: request.mode === 'url' ? (request.url ?? null) : null };
    return hold<ElicitationResult>(wait, card, signal, { action: 'cancel' }, (answer) => (typeof answer === 'object' && 'content' in answer ? { action: 'accept', content: answer.content } : { action: 'decline' }));
  }

  function begin(text: string): void {
    options.records.start(sessionId);
    emit({ type: 'prompt', text });
    state.prompt(isKeepWarmPing(text));
    setLive(startLive(Date.now()));
    wakeUntil = 0;
    steeredUntil = 0;
    interrupted = false;
    turn++;
    openCalls.clear();
  }

  function finish(outcome: 'done' | 'error' | 'limit' | 'stopped', text: string): void {
    options.records.end(sessionId);
    state.result(outcome, Date.now(), text);
    limitHit = false;
    interrupted = false;
    setLive(null);
    settle();
    if (steeredUntil > 0) steeredUntil = Date.now() + wakeMs;
    emit({ type: 'reply-end' });
    for (const message of held.splice(0)) give(message);
    options.onTurnEdge(sessionId, 'end');
  }

  function turnedDown(uuid: string): void {
    cancelAsync(uuid);
    untaken.delete(uuid);
    if (uuid === agentTurn && view.state === 'running') finish('stopped', '');
  }

  const cancelAsync = (uuid: string): void => void spawned?.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: `cancel-${uuid}`, request: { subtype: 'cancel_async_message', message_uuid: uuid } })}\n`);

  function toolsEnded(): void {
    steeredUntil = 0;
    options.onTurnEdge(sessionId, 'tools');
  }

  function give(message: ShellMessage): void {
    const uuid = randomUUID();
    appended.set(uuid, message);
    if (push(uuid, [{ kind: 'text', text: message.text }], null, message.query, false, false)) return;
    appended.delete(uuid);
    if (view.state === 'running') held.push(message);
    else options.onLeft?.(sessionId, [message]);
  }

  function handle(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'session_writes_lost') return options.onWritesLost?.(sessionId, message.lost.includes('transcript'));
    if (view.state === 'stopped') return;
    options.onMessage?.(sessionId, message);
    const untold = untoldOf(message);
    if (untold !== null) turnedDown(untold);
    if ((message.type === 'stream_event' || message.type === 'assistant') && message.parent_tool_use_id === null && view.state !== 'running') begin('');
    setLive(nextLive(live, message, options.cwd));
    if (message.type === 'assistant' || (message.type === 'stream_event' && message.event.type === 'message_start')) if (message.parent_tool_use_id === null) settle([...sending.values()].flatMap((prompt) => (prompt.steer === true ? [] : [prompt.id])));
    if (message.type === 'system' && (message.subtype === 'init' || message.subtype === 'status') && message.permissionMode !== undefined) reported(message.permissionMode);
    if (message.type === 'result' || (message.type === 'system' && (message.subtype === 'background_tasks_changed' || message.subtype === 'session_state_changed'))) judged = true;
    if (message.type === 'system' && message.subtype === 'session_state_changed') engineRunning = message.state === 'running';
    if (message.type === 'system' && message.subtype === 'session_state_changed' && message.state === 'idle' && view.state !== 'running') steeredUntil = 0;
    if (message.type === 'result') engineRunning = false;
    if (message.type === 'system' && (message.subtype === 'task_notification' || (message.subtype === 'background_tasks_changed' && message.tasks.length < tasks)) && view.state !== 'running') wakeUntil = Date.now() + wakeMs;
    if (message.type === 'system' && message.subtype === 'init' && message.apiKeySource !== 'none') {
      stop(`Claude Code uses an API key (${message.apiKeySource}), not your Claude plan. ${signInStep}`);
    } else if (message.type === 'stream_event' && message.parent_tool_use_id === null) {
      const event = message.event;
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') emit({ type: 'reply-delta', text: event.delta.text });
    } else if (message.type === 'rate_limit_event') {
      if (limitHitOf(message.rate_limit_info, sessionId, 0) !== null) limitHit = true;
      options.onRateLimit(message.rate_limit_info, sessionId);
    } else if (message.type === 'system' && message.subtype === 'commands_changed') {
      options.onCommands?.(message.commands, options.cwd);
    } else if (message.type === 'system' && message.subtype === 'background_tasks_changed') {
      tasks = message.tasks.length;
      state.tasks(tasks);
      runningTasks = message.tasks.map((task) => task.task_id);
      for (const task of message.tasks) taskFacts.set(task.task_id, { ...taskFacts.get(task.task_id), kind: taskKind(task.task_type), name: task.description, lastTool: taskFacts.get(task.task_id)?.lastTool ?? null, summary: taskFacts.get(task.task_id)?.summary ?? null });
      options.onTasks?.(sessionId);
    } else if (message.type === 'system' && message.subtype === 'task_started') {
      taskFacts.set(message.task_id, { kind: taskKind(message.task_type), name: message.description, lastTool: null, summary: null, ...(message.tool_use_id === undefined ? {} : { toolUseId: message.tool_use_id }) });
      options.taskStart?.(sessionId, message.task_id);
      options.onTasks?.(sessionId);
    } else if (message.type === 'system' && message.subtype === 'task_progress') {
      const known = taskFacts.get(message.task_id);
      taskFacts.set(message.task_id, { ...known, kind: known?.kind ?? 'task', name: known?.name ?? message.description, lastTool: message.last_tool_name ?? known?.lastTool ?? null, summary: message.summary ?? known?.summary ?? null });
      options.onTasks?.(sessionId);
    } else if (message.type === 'system' && message.subtype === 'task_notification') {
      finishedTasks = [{ id: message.task_id, name: taskFacts.get(message.task_id)?.name ?? message.task_id, status: message.status, summary: message.summary, durationMs: message.usage?.duration_ms ?? null, outputFile: message.output_file }, ...finishedTasks.filter((task) => task.id !== message.task_id)];
      options.onTasks?.(sessionId);
    } else if (message.type === 'assistant' && message.parent_tool_use_id === null) {
      if (message.message.id !== lastMessage && openCalls.size > 0) {
        openCalls.clear();
        toolsEnded();
      }
      lastMessage = message.message.id;
      for (const block of message.message.content) {
        if (block.type !== 'tool_use') continue;
        openCalls.add(block.id);
        options.records.tool(sessionId, block.id, 'runs');
      }
    } else if (message.type === 'user' && Array.isArray(message.message.content)) {
      const results = message.message.content.filter((block) => typeof block === 'object' && block.type === 'tool_result');
      for (const block of results) {
        if (block.type !== 'tool_result') continue;
        openCalls.delete(block.tool_use_id);
        options.records.tool(sessionId, block.tool_use_id, null);
      }
      if (results.length > 0 && message.parent_tool_use_id === null && openCalls.size === 0) toolsEnded();
    } else if (message.type === 'result') {
      const failed = message.is_error || message.subtype !== 'success';
      finish(interrupted ? 'stopped' : failed ? (limitHit ? 'limit' : 'error') : 'done', resultText(message));
      if (options.onContextUsage !== undefined) readUsage().catch(() => {});
    }
  }

  async function readUsage(): Promise<ContextUsage | null> {
    const current = engine;
    if (current === undefined) return null;
    const usage = await current.getContextUsage({ detail: 'summary' });
    if (typeof usage.model !== 'string' || typeof usage.rawMaxTokens !== 'number') return null;
    const threshold = typeof usage.autoCompactThreshold === 'number' ? { autoCompactThreshold: usage.autoCompactThreshold } : {};
    const read = { model: usage.model, rawMaxTokens: usage.rawMaxTokens, ...threshold, isAutoCompactEnabled: usage.isAutoCompactEnabled === true };
    try {
      options.onContextUsage?.(sessionId, read);
    } catch {}
    return read;
  }

  function cutOff(reason: string): void {
    options.onCut(sessionId);
    tasks = 0;
    state.tasks(0);
    if (view.state !== 'stopped') emit({ type: 'stopped', reason });
    state.stopped('cut-off', reason);
    end();
  }

  async function run(): Promise<void> {
    if (options.attach === undefined && !fs.existsSync(options.cwd)) {
      await new Promise((resolve) => setImmediate(resolve));
      if (!ended) stop(`The folder of this Session is gone, so Claude cannot start in it: ${options.cwd}.${options.goneHint?.(sessionId) ?? ''}`);
      return;
    }
    const resume = options.resume !== undefined && options.hasTranscript?.(sessionId) !== false ? options.resume : undefined;
    const compact = options.attach === undefined ? options.compactWindow?.(sessionId) : undefined;
    started = options.attach === undefined ? (compact ?? null) : (options.attachCompact ?? null);
    const tools = options.tools?.server(sessionId);
    const current = query({
      prompt: input(),
      options: {
        pathToClaudeCodeExecutable: options.enginePath,
        spawnClaudeCodeProcess: (spawnOptions) => (spawned = options.spawn(spawnOptions, sessionId, options.attach !== undefined, () => cut)),
        cwd: options.cwd,
        ...(resume === undefined ? { sessionId } : { resume, ...(options.resumeAt === undefined ? {} : { resumeSessionAt: options.resumeAt }) }),
        ...(options.allowedTools === undefined || options.allowedTools.length === 0 ? {} : { allowedTools: options.allowedTools }),
        ...engineSources(options.plugin),
        ...(tools === undefined ? {} : { mcpServers: { [harnessServerName]: tools } }),
        ...(options.appendSystemPrompt === undefined && options.incognito === undefined ? {} : { extraArgs: { ...(options.appendSystemPrompt === undefined ? {} : { 'append-system-prompt': options.appendSystemPrompt }), ...(options.incognito === undefined ? {} : { 'replay-user-messages': null }) } }),
        ...(options.incognito === undefined ? {} : { persistSession: false, forwardSubagentText: true }),
        env: { CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1', ...(options.cut === undefined ? {} : { CLAUDE_CODE_RESUME_INTERRUPTED_TURN: '1', CLAUDE_CODE_RESUME_INTERRUPTED_TURN_MAX_AGE_MS: String(options.cut) }), ...(options.subagentLimit === undefined ? {} : { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: String(options.subagentLimit) }), ...(options.newestFile === undefined ? {} : { HARNESS_NEWEST_MODELS: options.newestFile }), ...options.incognito?.env },
        includePartialMessages: true,
        includeHookEvents: true,
        enableFileCheckpointing: options.incognito === undefined,
        toolConfig: { askUserQuestion: { previewFormat: 'markdown' } },
        ...(startMode === undefined ? {} : { permissionMode: startMode }),
        ...(options.launch?.model == null ? {} : { model: options.launch.model }),
        ...(options.launch?.effort == null ? {} : { effort: options.launch.effort }),
        ...(options.launch?.additionalDirectories === undefined || options.launch.additionalDirectories.length === 0 ? {} : { additionalDirectories: options.launch.additionalDirectories }),
        ...(options.launch?.title == null || resume !== undefined ? {} : { title: options.launch.title }),
        ...(compact === undefined ? {} : { settings: compactFlag(compact), settingsDelivery: 'argv' as const }),
        askWhenAutoModeCannotCheck: true,
        allowDangerouslySkipPermissions: true,
        canUseTool: (tool, input, { signal, suggestions, decisionReason, toolUseID, autoModeUnchecked }) => {
          if (options.tools?.quiet.includes(tool) === true) return Promise.resolve({ behavior: 'allow', updatedInput: input });
          const card: Pending['card'] = { kind: toolWaitKind(tool) ?? 'permission', detail: toolWaitKind(tool) === 'plan' ? plainMarkdown(firstLine(planOf(input, view.turns.at(-1)?.reply ?? ''))) || tool : waitText(tool, input) };
          state.waiting(card.kind, card.detail, toolUseID);
          const stopped: PermissionResult = { behavior: 'deny', message: 'The request stopped.' };
          const reason = autoModeUnchecked === true ? [uncheckedReason, decisionReason].filter((part) => part !== undefined && part !== '').join(' ') : decisionReason;
          const answer = (given: WaitAnswer): PermissionResult => {
            const result = permission(tool, input, suggestions ?? [], autoModeUnchecked === true && (given === 'session' || given === 'always') ? 'once' : given);
            options.records.tool(sessionId, toolUseID, result.behavior === 'allow' ? 'runs' : null);
            return result;
          };
          options.records.tool(sessionId, toolUseID, 'waits');
          if (toolWaitKind(tool) === null) return hold({ kind: 'permission', id: toolUseID, tool, target: options.toolTarget?.(tool, input) ?? targetOf(input), input, reason: reason ?? null }, card, signal, stopped, answer);
          if (toolWaitKind(tool) === 'plan') return hold({ kind: 'plan', id: toolUseID, plan: planOf(input, view.turns.at(-1)?.reply ?? ''), file: text(input.planFilePath) || null }, card, signal, stopped, answer);
          if (toolWaitKind(tool) === 'question') return hold({ kind: 'question', id: toolUseID, questions: questionsOf(input), at: options.askedAt?.(sessionId, toolUseID) ?? new Date().toISOString() }, card, signal, stopped, answer);
          return new Promise((resolve) =>
            signal.addEventListener(
              'abort',
              () => {
                state.answered();
                resolve({ behavior: 'deny', message: 'The request stopped.' });
              },
              { once: true },
            ),
          );
        },
        onElicitation: (request, { signal, requestId }) => elicitation(request, requestId, signal),
        onUserDialog: (request, { signal, requestId }) => dialog(request, requestId, signal),
        supportedDialogKinds: ['goal_proposal'],
      },
    });
    engine = current;
    reading = (async () => {
      for await (const message of current) handle(message);
    })();
    reading.catch(() => {});
    try {
      const account = await current.accountInfo();
      options.onAccount?.(account);
      const problem = loginProblem(account);
      if (problem === null) {
        open = true;
        emit({ type: 'ready' });
        opened();
        if (options.attach !== undefined) tools?.instance.sendToolListChanged();
        wake?.();
        const lost = options.attach !== undefined && options.attachIdle !== true && view.state === 'running' && view.turns.every((turn) => turn.prompt === '') ? (options.lostPrompt?.() ?? null) : null;
        if (lost !== null) {
          view = { ...view, state: 'idle', turns: [] };
          push(randomUUID(), lost.parts, null);
        }
        void current.supportedCommands().then((commands) => options.onCommands?.(commands, options.cwd), () => {});
        void current.supportedModels().then((models) => options.onModels?.(models), () => {});
        for (const name of options.mcpOff?.() ?? []) current.toggleMcpServer(name, false).catch(() => {});
        if (options.launch?.fastMode === true) current.applyFlagSettings({ fastMode: true }).catch(() => {});
      } else {
        stop(problem);
      }
      await reading;
      lost(view.state === 'running' ? 'Claude Code stopped during the Turn.' : 'Claude Code stopped.');
    } catch (error) {
      const words = ended ? null : ((await options.lastWords?.(sessionId)) ?? null);
      lost(`Claude Code stopped: ${words ?? (error instanceof Error ? error.message : String(error)).replace(/^Claude Code process /, 'its process ')}`);
    }
  }

  function lost(reason: string): void {
    if (ended) return;
    if (options.incognito !== undefined) return stop(`${reason.replace(/[^.]$/, '$&.')} ${incognitoOver}`);
    if (view.state === 'running' && (open || options.attach !== undefined || options.cut !== undefined)) cutOff(reason);
    else if (!open) stop(reason);
    else if (tasks > 0) {
      const ran = tasks === 1 ? 'a background task ran, so the task stopped too' : `${tasks} background tasks ran, so they stopped too`;
      tasks = 0;
      state.tasks(0);
      stop(`Claude Code stopped while ${ran}. Your next Prompt starts it again.`);
    } else {
      end();
      options.onGone?.(sessionId);
    }
  }

  async function askEngine<T>(ask: (current: Query) => Promise<T>): Promise<T | null> {
    if (engine === undefined || !open) return null;
    const over = reading;
    try {
      return await ask(engine);
    } catch (error) {
      const gone = await Promise.race([over.then(() => true, () => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), goneMs).unref())]);
      if (gone) return null;
      throw error;
    }
  }

  async function engineReady(): Promise<Query | null> {
    if (running === undefined && !ended) running = run();
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, readyMs).unref());
    await Promise.race([ready, timeout]);
    return open && !ended && engine !== undefined ? engine : null;
  }

  function sent(pushed: boolean, text: string, uuid: string): boolean {
    if (pushed && readAgentMessage(text) === null) state.sent(firstLine(text), uuid);
    return pushed;
  }

  function push(uuid: string, parts: readonly DraftPart[], priority: 'next' | 'now' | null, query = true, harness = false, back = !harness && priority !== 'next'): boolean {
    const text = draftText(parts);
    if (ended || view.state === 'stopped' || (view.state === 'running' && priority === null)) return false;
    const idle = view.state !== 'running';
    const agent = readAgentMessage(text);
    const unsigned = harness || agent !== null;
    if (!query) {
      prompts.push({ type: 'user', uuid, session_id: '', parent_tool_use_id: null, message: { role: 'user', content: text }, shouldQuery: false } as SDKUserMessage);
      wake?.();
      if (running === undefined) running = run();
      return true;
    }
    if (idle && startMode !== undefined && view.mode !== undefined && view.mode !== startMode && view.mode !== 'plan') quiet(engine?.setPermissionMode(startMode));
    if (!unsigned) options.sentPrompts.record(sessionId, uuid, parts);
    if (idle) agentTurn = agent === null ? null : uuid;
    if (idle) begin(text);
    else steeredUntil = Infinity;
    const typedModel = /^\/model\s+(\S+)$/.exec(text.trim())?.[1];
    if (typedModel !== undefined) options.onModel?.(sessionId, typedModel);
    untaken.set(uuid, { parts, back: back && !unsigned });
    if (!unsigned && !appended.has(uuid)) sending.set(uuid, { id: uuid, parts, at: Date.now(), ...(priority === null ? {} : { steer: true as const }) });
    const pastes = parts.flatMap((part) => (part.kind === 'paste' ? [part.text] : []));
    const steer = priority === 'now' ? { priority, ...(unsigned ? {} : { origin: { kind: 'human' } }) } : priority === 'next' ? { priority } : {};
    const note = unsigned ? null : (options.promptNote?.(sessionId, text) ?? null);
    prompts.push({ type: 'user', uuid, session_id: '', parent_tool_use_id: null, message: { role: 'user', content: contentOf(note === null ? text : withNote(text, note), parts) }, inline_pastes: pastes, ...steer, ...(agent === null ? {} : { origin: agentOrigin(agent) }) } as SDKUserMessage);
    wake?.();
    callEach(liveListeners, []);
    if (running === undefined) {
      options.onStart(sessionId);
      running = run();
    }
    return true;
  }

  if (options.incognito?.over === true) {
    ended = true;
    view = { ...emptySession, state: 'stopped', stopReason: `Claude Code stopped. ${incognitoOver}` };
  } else if (options.attach !== undefined && options.attachIdle === true) {
    view = { ...emptySession, state: 'idle' };
    running = run();
  } else if (options.attach !== undefined || options.cut !== undefined) {
    view = { ...emptySession, state: 'running', turns: [{ prompt: '', reply: '', done: false }] };
    state.prompt();
    if (options.cut !== undefined) options.records.start(sessionId);
    setLive(options.cut === undefined ? joinLive(Date.now()) : startLive(Date.now()));
    running = run();
  }

  return {
    id: sessionId,
    view: () => view,
    nextMode: () => (view.state !== 'running' && startMode !== undefined && view.mode !== 'plan' ? startMode : view.mode),
    send(parts, from, id) {
      const text = draftText(parts);
      if (from === 'harness') return push(randomUUID(), parts, null, true, true);
      if (from === 'steer') return push(randomUUID(), parts, view.state === 'running' ? 'next' : null, true, true);
      if (options.onShell !== undefined && isShell(parts)) {
        options.sentPrompts.record(sessionId, randomUUID(), parts);
        options.onShell(sessionId, text.slice(1).trim(), options.cwd);
        return true;
      }
      const uuid = id ?? randomUUID();
      return sent(push(uuid, parts, null), text, uuid);
    },
    append(messages) {
      if (view.state === 'running') held.push(...messages);
      else for (const message of messages) give(message);
    },
    queue(uuid, parts, priority) {
      return sent(push(uuid, parts, priority), draftText(parts), uuid);
    },
    cancel(uuid) {
      const waiting = prompts.findIndex((prompt) => prompt.uuid === uuid);
      if (waiting >= 0) prompts.splice(waiting, 1);
      else cancelAsync(uuid);
      untaken.delete(uuid);
      options.sentPrompts.takenBack(sessionId, uuid);
      settle([uuid], 0);
    },
    answer(id, answer) {
      const item = pending.get(id);
      if (item === undefined) return false;
      item.answer(answer);
      return true;
    },
    mode(mode) {
      asked(mode);
      quiet(engine?.setPermissionMode(mode));
    },
    change(change) {
      if (change.permissionMode != null) {
        const before = view.mode;
        asked(change.permissionMode);
        quiet(engine?.setPermissionMode(change.permissionMode).catch(() => !ended && before !== undefined && reported(before)));
      }
      const { model } = change;
      const set = model == null ? undefined : engine?.setModel(model);
      if (options.onContextUsage !== undefined) quiet(set?.then(readUsage));
      const refused = Promise.resolve(set).then(
        () => {
          if (model != null) options.onModel?.(sessionId, model);
          return null;
        },
        (error: unknown) => {
          const text = error instanceof Error ? error.message : String(error);
          return !ended && /\bmodel\b/i.test(text) ? text : null;
        },
      );
      if (change.effort != null) quiet(engine?.applyFlagSettings({ effortLevel: change.effort }));
      if (change.additionalDirectories !== undefined) {
        directories = change.additionalDirectories;
        quiet(engine?.applyFlagSettings({ permissions: { additionalDirectories: change.additionalDirectories } }));
      }
      if (change.fastMode !== undefined) quiet(engine?.applyFlagSettings({ fastMode: change.fastMode }));
      return refused;
    },
    compactStart: () => (ended || engine === undefined ? null : started),
    async usage() {
      if (view.state === 'stopped' || (await engineReady()) === null) return null;
      return readUsage();
    },
    untaken: untakenParts,
    takeUntaken() {
      const parts = untakenParts();
      const back = new Set([...untaken].flatMap(([uuid, item]) => (item.back ? [uuid] : [])));
      prompts.splice(0, prompts.length, ...prompts.filter((prompt) => !back.has(prompt.uuid ?? '')));
      for (const uuid of back) untaken.delete(uuid);
      settle([...back], 0);
      return parts;
    },
    sending: () => [...sending.values()],
    busy,
    asking: () => asking > 0,
    hold: () => (view.state === 'running' && pending.size === 0 ? 'turn' : tasks > 0 ? 'task' : pending.size > 0 ? null : engineRunning || Date.now() < Math.max(wakeUntil, steeredUntil) ? 'turn' : !judged && Date.now() - attachedAt < judgeMs ? 'task' : null),
    generateTitle(description) {
      void ready.then(() => (engine as unknown as { generateSessionTitle(description: string, options: { persist: boolean }): Promise<string> }).generateSessionTitle(description, { persist: true })).catch(() => {});
    },
    async rewindFiles(promptUuid) {
      const current = await engineReady();
      if (current === null) return { canRewind: false, error: 'Claude Code did not start, so the code stays as it is.' };
      try {
        const { canRewind, error, filesChanged = [] } = await current.rewindFiles(promptUuid, { dryRun: true });
        return canRewind ? { filesChanged, ...(await current.rewindFiles(promptUuid)) } : { canRewind, ...(error === undefined ? {} : { error }) };
      } catch (error) {
        return { canRewind: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    async askSide(question, history, signal) {
      asking++;
      try {
        const asker = (await engineReady()) as unknown as SideAsker | null;
        if (asker === null) throw new SideRefused(view.stopReason ?? 'Claude Code did not start, so it cannot answer.');
        if (typeof asker.askSideQuestion !== 'function') throw new SideRefused(noSideQuestions);
        return await asker.askSideQuestion(question, { history: [...history], signal });
      } finally {
        asking--;
      }
    },
    async remoteControl(enabled, name) {
      if (!enabled && (engine === undefined || !open)) return null;
      if (view.state === 'stopped') throw new Error(view.stopReason ?? 'Claude Code stopped.');
      const requester = (await engineReady()) as unknown as ControlRequester | null;
      if (requester === null) throw new Error(view.stopReason ?? 'Claude Code did not start.');
      if (typeof requester.request !== 'function') throw new Error('This Engine has no Remote Control call.');
      const reply = await requester.request({ subtype: 'remote_control', enabled, ...(name === undefined ? {} : { name }) });
      return enabled ? text(record(reply.response).session_url) || null : null;
    },
    interrupt() {
      if (view.state !== 'running') return;
      const waiting = prompts.filter((prompt) => untaken.has(prompt.uuid ?? ''));
      if (!open && waiting.length > 0) {
        prompts.splice(0, prompts.length, ...prompts.filter((prompt) => !waiting.includes(prompt)));
        settle(waiting.map((prompt) => prompt.uuid ?? ''), 0);
        finish('stopped', '');
        for (const prompt of waiting) untaken.delete(prompt.uuid ?? '');
        return;
      }
      interrupted = true;
      steeredUntil = 0;
      quiet(engine?.interrupt());
      const stopped = turn;
      setTimeout(() => {
        if (!ended && view.state === 'running' && turn === stopped) options.onStuck?.(sessionId);
      }, options.stuckMs ?? stuckMs).unref();
    },
    tasks() {
      if (engine === undefined) return null;
      return {
        running: runningTasks.flatMap((id) => {
          const facts = taskFacts.get(id);
          return facts === undefined ? [] : [{ id, kind: facts.kind, name: facts.name, startedAt: options.taskStart?.(sessionId, id) ?? Date.now(), lastTool: facts.lastTool, summary: facts.summary, ...(facts.toolUseId === undefined ? {} : { toolUseId: facts.toolUseId }) }];
        }),
        finished: finishedTasks,
      };
    },
    async stopTask(taskId) {
      if (engine !== undefined && open) await engine.stopTask(taskId);
    },
    async taskOutput(taskId) {
      if (engine === undefined || !open) return '';
      const reply = (await (engine as unknown as { getTaskOutput(id: string): Promise<{ output?: unknown; content?: unknown } | undefined> }).getTaskOutput(taskId)) ?? {};
      const text = typeof reply.output === 'string' ? reply.output : typeof reply.content === 'string' ? reply.content : '';
      return text.slice(-taskOutputBytes);
    },
    async mcp() {
      return (await askEngine((current) => current.mcpServerStatus()))?.map((server) => ({ name: server.name, status: server.status, tools: server.tools?.length ?? 0, error: server.error ?? null })) ?? null;
    },
    async mcpReconnect(name) {
      if (engine !== undefined && open) await engine.reconnectMcpServer(name);
    },
    async mcpToggle(name, enabled) {
      if (engine === undefined || !open) return;
      await engine.toggleMcpServer(name, enabled);
    },
    async contextDetail() {
      const usage = (await askEngine((current) => current.getContextUsage({ detail: 'full' }))) as unknown as Record<string, unknown> | null;
      if (usage === null) return null;
      const { totalTokens, maxTokens, rawMaxTokens } = usage;
      if (typeof totalTokens !== 'number' || typeof maxTokens !== 'number' || typeof rawMaxTokens !== 'number' || rawMaxTokens <= 0) return null;
      const skills = (usage.skills as Record<string, unknown> | null | undefined)?.skillFrontmatter;
      return {
        categories: rowsOf(usage.categories, (row) => (typeof row.name === 'string' && typeof row.tokens === 'number' && kinds.has(row.kind) ? { id: typeof row.id === 'string' ? row.id : null, name: row.name, tokens: row.tokens, kind: row.kind as ContextDetail['categories'][number]['kind'] } : null)),
        totalTokens,
        maxTokens,
        rawMaxTokens,
        memoryFiles: rowsOf(usage.memoryFiles, (row) => (typeof row.path === 'string' && typeof row.tokens === 'number' ? { path: row.path, tokens: row.tokens } : null)),
        mcpTools: rowsOf(usage.mcpTools, (row) => (typeof row.name === 'string' && typeof row.serverName === 'string' && typeof row.tokens === 'number' ? { name: row.name, serverName: row.serverName, tokens: row.tokens } : null)),
        skills: rowsOf(skills, (row) => (typeof row.name === 'string' && typeof row.tokens === 'number' ? { name: row.name, tokens: row.tokens } : null)),
        agents: rowsOf(usage.agents, (row) => (typeof row.agentType === 'string' && typeof row.tokens === 'number' ? { name: row.agentType, tokens: row.tokens } : null)),
      };
    },
    async afterDialog(change) {
      const current = engine;
      if (current === undefined || view.state === 'stopped') return;
      try {
        if (change.kind === 'mcp') await current.reconnectMcpServer(change.server);
        else if (change.kind === 'login') options.onAccount?.(await current.accountInfo());
        else {
          await current.reloadPlugins();
          await current.reloadSkills();
          options.onCommands?.(await current.supportedCommands(), options.cwd);
        }
      } catch {}
    },
    live: () => (live === null ? null : liveOf(live)),
    onLive(listener) {
      liveListeners.add(listener);
      return () => liveListeners.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close(requested) {
      if (requested === true) {
        options.records.end(sessionId);
        if (view.state === 'running') state.result('stopped', Date.now());
      }
      end();
      await running;
      if (requested === true || !cut) state.detach();
    },
  };
}
