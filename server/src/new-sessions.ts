import fs from 'node:fs';
import type { SessionList } from '@harness/extension-api';
import { effortLevels, heldDefaults, launchOptionsOf, newSessionStateOf, noModels, type EngineDefaults, type LaunchOptions, type ModelList, type NewSessionState } from '@harness/protocol/launch';
import { readEngineDefaults } from './engine-defaults.ts';

const tailChunk = 256 * 1024;
const assistantMark = Buffer.from('"type":"assistant"');
const userMark = Buffer.from('"type":"user"');

export type LastReply = { model: string; effort: string | null; at: number | null };

const lastReplies = new Map<string, { size: number; mtime: number; reply: LastReply | null }>();

function replyOf(line: Buffer): LastReply | null {
  if (!line.includes(assistantMark)) return null;
  try {
    const parsed = JSON.parse(line.toString('utf8')) as { type?: unknown; isSidechain?: unknown; effort?: unknown; timestamp?: unknown; message?: { model?: unknown } };
    const model = parsed.message?.model;
    if (parsed.type !== 'assistant' || parsed.isSidechain === true || typeof model !== 'string' || model.startsWith('<')) return null;
    const at = typeof parsed.timestamp === 'string' ? Date.parse(parsed.timestamp) : Number.NaN;
    return { model, effort: typeof parsed.effort === 'string' ? parsed.effort : null, at: Number.isNaN(at) ? null : at };
  } catch {
    return null;
  }
}

function askedAt(line: Buffer): number | null {
  if (!line.includes(userMark)) return null;
  try {
    const parsed = JSON.parse(line.toString('utf8')) as { type?: unknown; isSidechain?: unknown; timestamp?: unknown };
    const at = parsed.type === 'user' && parsed.isSidechain !== true && typeof parsed.timestamp === 'string' ? Date.parse(parsed.timestamp) : Number.NaN;
    return Number.isNaN(at) ? null : at;
  } catch {
    return null;
  }
}

function* linesFromEnd(handle: number, size: number): Generator<Buffer> {
  let tail: Buffer[] = [];
  for (let end = size; end > 0; ) {
    const start = Math.max(0, end - tailChunk);
    const chunk = Buffer.alloc(end - start);
    fs.readSync(handle, chunk, 0, chunk.length, start);
    let stop = chunk.length;
    for (let at = chunk.lastIndexOf(10, stop - 1); stop > 0 && at !== -1; at = stop > 0 ? chunk.lastIndexOf(10, stop - 1) : -1) {
      yield Buffer.concat([chunk.subarray(at + 1, stop), ...tail]);
      tail = [];
      stop = at;
    }
    tail = [chunk.subarray(0, stop), ...tail];
    end = start;
  }
  yield Buffer.concat(tail);
}

function readLastReply(handle: number, size: number): LastReply | null {
  let reply: LastReply | null = null;
  for (const line of linesFromEnd(handle, size)) {
    if (reply === null) reply = replyOf(line);
    else {
      const at = askedAt(line);
      if (at !== null) return { ...reply, at };
    }
  }
  return reply;
}

export function lastReplyOptionsOf(file: string): LastReply | null {
  try {
    const { size, mtimeMs } = fs.statSync(file);
    const kept = lastReplies.get(file);
    if (kept !== undefined && kept.size === size && kept.mtime === mtimeMs) return kept.reply;
    const handle = fs.openSync(file, 'r');
    try {
      const reply = readLastReply(handle, size);
      lastReplies.set(file, { size, mtime: mtimeMs, reply });
      return reply;
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return null;
  }
}

export function newerChoice<E extends string | null>(stored: { model: string | null; effort: E; savedAt?: number | null }, reply: LastReply | null): { model: string | null; effort: E | (typeof effortLevels)[number] } {
  const savedAt = stored.savedAt ?? null;
  if (reply === null || (savedAt !== null && (reply.at === null || savedAt > reply.at))) return { model: stored.model, effort: stored.effort };
  return { model: reply.model, effort: effortLevels.find((level) => level === reply.effort) ?? stored.effort };
}

export type NewSessions = {
  defaults(): EngineDefaults;
  stateFor(activeSessionId: string | null, folder?: string): NewSessionState;
  launchOf(state: unknown, resolved?: EngineDefaults): LaunchOptions;
  held(state: unknown, folder: string, resolved: EngineDefaults): NewSessionState;
  resumeLaunch(sessionId: string): LaunchOptions;
  lastReply(sessionId: string): LastReply | null;
};

export function createNewSessions(options: { claudeFolder: string; scratchFolder: string; sessions: Pick<SessionList, 'list' | 'get'>; models?: () => ModelList }): NewSessions {
  const folderOf = (sessionId: string): string | null => {
    const listed = options.sessions.get(sessionId);
    const folder = listed?.project?.path ?? listed?.folder ?? null;
    return folder !== null && fs.existsSync(folder) ? folder : null;
  };
  const newestFolder = (): string | null => {
    const sorted = [...options.sessions.list()].sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
    for (const session of sorted) {
      const folder = folderOf(session.sessionId);
      if (folder !== null) return folder;
    }
    return null;
  };
  const models = (): ModelList => options.models?.() ?? noModels;
  const defaults = (): EngineDefaults => readEngineDefaults(options.claudeFolder, models());
  const lastReply = (sessionId: string): LastReply | null => {
    const listed = options.sessions.get(sessionId);
    return listed === undefined ? null : lastReplyOptionsOf(listed.file);
  };
  return {
    defaults,
    stateFor(activeSessionId, folder) {
      return { ...newSessionStateOf(undefined), folder: folder ?? (activeSessionId === null ? null : folderOf(activeSessionId)) ?? newestFolder() };
    },
    resumeLaunch(sessionId) {
      const listed = options.sessions.get(sessionId);
      const launch = launchOptionsOf({ ...newSessionStateOf(undefined), folder: listed?.folder ?? listed?.project?.path ?? null }, defaults(), options.scratchFolder, models());
      return { ...launch, ...newerChoice(launch, lastReply(sessionId)) };
    },
    lastReply,
    launchOf(state, resolved) {
      const given = newSessionStateOf(state);
      const parsed = given.worktreeFolder === null || fs.existsSync(given.worktreeFolder) ? given : { ...given, worktreeFolder: null };
      return launchOptionsOf(parsed, heldDefaults(parsed) ?? resolved ?? defaults(), newestFolder() ?? options.scratchFolder, models());
    },
    held(state, folder, resolved) {
      return { ...newSessionStateOf(state), folder, held: { ...resolved, folder } };
    },
  };
}
