import { z } from 'zod';
import type { ClientMessage, ServerMessage } from './index.ts';
import { answersTo } from './peer-channel.ts';

export const HeldMark = z.object({ held: z.string().min(1).max(80), again: z.boolean().optional() });

export type HeldMark = z.infer<typeof HeldMark>;

type Kind = ClientMessage['type'];

const heldKinds: ReadonlySet<Kind> = new Set<Kind>([
  'send-prompt',
  'send-now',
  'stop',
  'shell-stop',
  'engine-stop',
  'continue',
  'answer',
  'ask-answer',
  'open-anyway',
  'queue-remove',
  'queue-edit',
  'queue-move',
  'queue-send-now',
  'queue-take',
  'launch-change',
  'add-dir',
  'set-mark',
  'session-seen',
  'pin-order',
  'project-order',
  'project-group',
  'keep-going',
  'keep-warm',
  'remote-control',
  'compact-window',
  'side-ask',
  'side-stop',
  'side-clear',
  'side-pick',
  'settings-change',
  'project-settings-save',
  'terminal-input',
]);

export const isHeld = (type: Kind): boolean => heldKinds.has(type);

const prompts: ReadonlySet<Kind> = new Set<Kind>(['send-prompt', 'send-now']);

export const isPrompt = (type: Kind): boolean => prompts.has(type);

const steps: ReadonlySet<Kind> = new Set<Kind>([
  'open-session',
  'open-remote',
  'history',
  'tab-new',
  'tab-new-session',
  'tab-page',
  'tab-page-state',
  'tab-activate',
  'tab-close',
  'tab-close-others',
  'tab-move',
  'tab-place',
  'tab-resize',
  'tab-reopen',
  'tab-reopen-last',
  'tab-lock',
  'rail',
  'terminal-new',
  'terminal-input',
  'terminal-close',
  'terminal-pane',
  'terminal-layout',
  'delete-run',
]);

export const isStep = (type: Kind): boolean => steps.has(type);

const openers: ReadonlySet<Kind> = new Set<Kind>(['open-session', 'open-remote', 'history', 'tab-activate', 'tab-new', 'tab-new-session', 'tab-page', 'terminal-open']);

export const opensView = (type: Kind): boolean => openers.has(type);

const sentAgainByPage: ReadonlySet<Kind> = new Set<Kind>([
  'ping',
  'save-draft',
  'window-shown',
  'window-view',
  'chat-open',
  'chat-close',
  'chat-load',
  'chat-jump',
  'ext-watch',
  'ext-unwatch',
  'draft-load',
  'stash-load',
  'tool-output',
  'tool-detail',
  'find-hits',
  'terminal-ack',
  'terminal-resize',
  'agent-call',
]);

const steady: ReadonlySet<Kind> = new Set<Kind>(['tab-page-state', 'terminal-input']);

const moves: ReadonlySet<Kind> = new Set<Kind>(['terminal-open', 'terminal-tab', 'mentions', 'prompt-search']);

const urgent: ReadonlySet<Kind> = new Set<Kind>(['stop', 'shell-stop', 'engine-stop', 'continue', 'queue-send-now', 'side-ask', 'side-stop', 'terminal-input', 'terminal-run', 'dialog-run', 'start-command-run', 'session-action', 'path-action']);

const latest: ReadonlySet<Kind> = new Set<Kind>(['chat-scroll', 'tab-page-state']);

const stepMs = 10_000;

const urgentMs = 60_000;

const changeMs = 300_000;

export function holdMs(message: ClientMessage): number | null {
  const type = message.type === 'peer-send' ? (message.message as ClientMessage).type : message.type;
  if (sentAgainByPage.has(type)) return null;
  if (isPrompt(type)) return Infinity;
  if (moves.has(type) || (isStep(type) && !steady.has(type))) return stepMs;
  return urgent.has(type) ? urgentMs : changeMs;
}

type Fields = Record<string, unknown>;

export function sameHold(message: ClientMessage): string | null {
  if (!latest.has(message.type)) return null;
  const { sessionId, tab, page }: Fields = message;
  return JSON.stringify([message.type, sessionId, tab, page]);
}

const answers: Partial<Record<Kind, ServerMessage['type']>> = {
  'ext-call': 'ext-result',
  fork: 'fork-result',
  'session-rename': 'session-rename-result',
  'attach-data': 'attached',
  'attach-path': 'attached',
  'path-kind': 'path-kind',
  'path-moves': 'path-moves',
  'command-definition': 'command-definition',
  'draft-add': 'session-action-result',
  'session-send': 'session-action-result',
  'session-resend': 'session-action-result',
  'session-action': 'session-action-result',
  'path-action': 'session-action-result',
  'project-action': 'session-action-result',
  'move-check': 'session-action-result',
  'move-run': 'session-action-result',
  'fallback-move': 'session-action-result',
  'start-command-run': 'start-command-result',
  'delete-plan': 'delete-plan',
  'delete-run': 'delete-result',
  'terminal-busy': 'terminal-busy',
  'terminal-end': 'terminal-busy',
  'device-ticket': 'device-ticket-result',
  'session-words': 'session-words',
  'project-settings-load': 'project-settings',
  'project-settings-save': 'project-settings',
  'session-facts': 'session-facts',
  'folder-facts': 'folder-facts',
  'rewind-targets': 'rewind-targets',
  rewind: 'rewind-result',
  'prompt-history': 'prompt-history',
  'prompt-search': 'prompt-search',
  mentions: 'mentions',
  'recent-commands': 'recent-commands',
  'recent-command-remove': 'recent-commands',
  'keep-warm-list': 'keep-warm-list',
  'account-read': 'account',
};

export const isAsk = (message: ClientMessage): boolean => answers[message.type] !== undefined && (message.type !== 'fork' || message.id !== undefined);

export const isAnswer = (ask: ClientMessage, given: ServerMessage): boolean => isAsk(ask) && (given.type === answers[ask.type] || given.type === 'remote-refused') && answersTo(ask, given);

export function noAnswer(ask: ClientMessage, error: string): ServerMessage[] {
  const id = 'id' in ask && typeof ask.id === 'number' ? ask.id : 0;
  const type = answers[ask.type];
  if (ask.type === 'session-rename') return [{ type: 'session-rename-result', sessionId: ask.sessionId, error }];
  if (ask.type === 'rewind') return [{ type: 'rewind-result', sessionId: ask.sessionId, error }];
  if (ask.type === 'delete-run') return [{ type: 'delete-result', id, result: { moved: [], kept: ask.sessionIds.map((sessionId) => ({ sessionId, reason: error })), size: 0 } }];
  if (type === 'session-action-result') return [{ type, id, error }];
  if (type === 'attached') return [{ type, id, part: null, error }];
  if (type === 'fork-result') return [{ type, id, sessionId: null, error }];
  if (type === 'start-command-result') return [{ type, id, ok: false, text: error }];
  if (type === 'device-ticket-result') return [{ type, id, url: null, error }];
  if (type === 'path-kind') return [{ type, id, folder: false }];
  return [];
}
