import { createHash } from 'node:crypto';
import path from 'node:path';
import type { TranscriptEvent, TranscriptFile } from '@harness/extension-api';
import { incognitoLogBytes, shortenedLine } from '@harness/protocol/incognito';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { appendMemoryFile, memoryText, removeMemoryFiles, setMemoryFile } from '../transcript/memory-files.ts';

type Raw = Record<string, unknown>;

type Thread = { file: TranscriptFile; last: string | null; held: Raw[]; heldId: string | null; openCalls: Record<string, string>; bytes: number; said: string };

type Agent = { type?: string; description?: string; call?: string; parent?: string; prompt?: string; startedAt?: string };

export type MemoryTranscriptOptions = {
  folder: string;
  sessionId: string;
  cwd: string;
  sentPrompts: () => ReadonlySet<string>;
  emit(event: TranscriptEvent): void;
  now?: () => number;
  limit?: number;
};

export type MemoryTranscript = {
  file: string;
  reached(uuid: string): boolean;
  lines(): number;
  lastAt(): number | null;
  sent(line: string): void;
  take(line: string): void;
  end(): void;
  replay(listener: (event: TranscriptEvent) => void): void;
  remove(): void;
};

export const memoryTranscriptFile = (folder: string, sessionId: string): string => path.join(folder, `${sessionId}.jsonl`);

const object = (value: unknown): Raw | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null);
function parsed(line: string): Raw | null {
  try {
    return object(JSON.parse(line));
  } catch {
    return null;
  }
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

function blocksOf(raw: Raw): Raw[] {
  const content = object(raw.message)?.content;
  return Array.isArray(content) ? content.map(object).filter((block) => block !== null) : [];
}

function wordsOf(raw: Raw): string {
  const content = object(raw.message)?.content;
  return typeof content === 'string' ? content : blocksOf(raw).map((block) => text(block.text) ?? '').join('\n');
}

const timeOf = (raw: Raw): string | undefined => text(raw.timestamp) ?? text(raw.written_at);

const callsTool = (raw: Raw): boolean => blocksOf(raw).some((block) => block.type === 'tool_use');
const failed = (raw: Raw): boolean => typeof raw.error === 'string';

function madeId(from: string): string {
  const hash = createHash('sha1').update(from).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const notPrompt = /^\s*(?:<(?:command-name|command-message|local-command-|bash-)|\[Request interrupted by user)/;
const interrupted = /^\s*\[Request interrupted by user/;
const commandName = /^\s*<command-(?:name|message)>/;
const commandOutput = /^\s*<local-command-std(?:out|err)>/;

export function createMemoryTranscript(options: MemoryTranscriptOptions): MemoryTranscript {
  const { sessionId, cwd } = options;
  const now = options.now ?? Date.now;
  const main = memoryTranscriptFile(options.folder, sessionId);
  const projectFolder = path.basename(options.folder);
  const threads = new Map<string, Thread>();
  const agents = new Map<string, Agent>();
  const agentOfCall = new Map<string, string>();
  const promptFacts = new Map<string, Raw>();
  const sent = new Map<string, Raw>();
  const taken = new Set<string>();
  const background = new Set<string>();
  const notes = new Map<string, Raw>();
  const outputs: Raw[] = [];
  let room = options.limit ?? incognitoLogBytes;
  let version: string | undefined;
  let open = false;
  let summaryNext = false;
  let count = 0;
  let lastAt: number | null = null;

  const agentFile = (agentId: string, end: string): string => path.join(options.folder, sessionId, 'subagents', `agent-${agentId}${end}`);

  const newThread = (file: TranscriptFile): Thread => ({ file, last: null, held: [], heldId: null, openCalls: {}, bytes: 0, said: '' });

  const mainThread = newThread({ path: main, kind: 'transcript', projectFolder, sessionId });
  threads.set('', mainThread);
  setMemoryFile(main, '');

  function threadOfAgent(agentId: string): Thread {
    const known = threads.get(agentId);
    if (known !== undefined) return known;
    const thread = newThread({ path: agentFile(agentId, '.jsonl'), kind: 'subagent', projectFolder, sessionId, agentId });
    threads.set(agentId, thread);
    options.emit({ type: 'added', file: thread.file });
    return thread;
  }

  function startThread(thread: Thread): void {
    const agent = agents.get(thread.file.agentId ?? '');
    if (thread.last === null && agent?.prompt !== undefined) write(thread, { type: 'user', uuid: madeId(`agent:${thread.file.agentId}`), timestamp: agent.startedAt, message: { role: 'user', content: agent.prompt } });
  }

  function meet(agentId: string, seen: Agent): void {
    const known = agents.get(agentId);
    if (seen.call !== undefined) agentOfCall.set(seen.call, agentId);
    const agent: Agent = { type: known?.type ?? seen.type, description: known?.description ?? seen.description, call: known?.call ?? seen.call, parent: known?.parent ?? seen.parent, prompt: known?.prompt ?? seen.prompt, startedAt: known?.startedAt ?? seen.startedAt };
    agents.set(agentId, agent);
    const meta = JSON.stringify({ agentType: agent.type, description: agent.description, toolUseId: agent.call, parentAgentId: agent.parent });
    if (memoryText(agentFile(agentId, '.meta.json')) !== meta) setMemoryFile(agentFile(agentId, '.meta.json'), meta);
  }

  function threadOf(raw: Raw): Thread {
    const call = text(raw.parent_tool_use_id);
    const agentId = text(raw.agent_id) ?? agentOfCall.get(call ?? '');
    if (agentId === undefined) return mainThread;
    meet(agentId, { type: text(raw.subagent_type), description: text(raw.task_description), call });
    return threadOfAgent(agentId);
  }

  function shorten(): void {
    const total = (): number => [...threads.values()].reduce((sum, thread) => sum + thread.bytes, 0);
    for (const share of [0.5, 1]) {
      if (total() <= room) return;
      for (const thread of threads.values()) {
        const lines = memoryText(thread.file.path).split('\n').slice(0, -1);
        const old = Math.ceil(lines.length * share);
        const kept = lines.map((line, index) => `${index < old ? shortenedLine(line) : line}\n`).join('');
        setMemoryFile(thread.file.path, kept);
        thread.bytes = Buffer.byteLength(kept);
      }
    }
    room = Math.max(room, total() * 2);
  }

  function write(thread: Thread, line: Raw): void {
    const uuid = text(line.uuid) ?? madeId(`${sessionId}:${count}`);
    const timestamp = text(line.timestamp) ?? new Date(now()).toISOString();
    const { agentId } = thread.file;
    const body = JSON.stringify({ parentUuid: thread.last, isSidechain: agentId !== undefined, agentId, ...line, uuid, timestamp, userType: 'external', entrypoint: 'sdk-ts', cwd, sessionId, version });
    thread.last = uuid;
    count += 1;
    lastAt = Math.max(lastAt ?? 0, Date.parse(timestamp) || now());
    const { from, to } = appendMemoryFile(thread.file.path, `${body}\n`);
    thread.bytes = to;
    const reading = createReading(new Map(Object.entries(thread.openCalls)));
    readBuffer(Buffer.from(body), reading, agentId === undefined ? options.sentPrompts() : undefined);
    thread.openCalls = Object.fromEntries([...reading.toolNames].filter(([id]) => !reading.answered.has(id)));
    options.emit({ type: 'lines', file: thread.file, from, to, lines: reading.lines.map(({ sidePath: _sidePath, ...item }) => item), customTitles: [], aiTitles: [], queue: [] });
    shorten();
  }

  function flush(thread: Thread, stop: string | null, usage?: Raw | null): void {
    thread.heldId = null;
    for (const raw of thread.held.splice(0)) {
      const message = object(raw.message) ?? {};
      thread.said = wordsOf(raw).trim() || thread.said;
      write(thread, {
        type: 'assistant',
        uuid: raw.uuid,
        timestamp: timeOf(raw),
        requestId: raw.request_id,
        message: { ...message, stop_reason: text(message.stop_reason) ?? (failed(raw) ? 'stop_sequence' : stop), usage: { ...object(message.usage), ...usage } },
        ...(failed(raw) ? { isApiErrorMessage: true, error: raw.error, apiErrorStatus: raw.api_error_status } : {}),
      });
    }
  }

  const settle = (thread: Thread): void => flush(thread, thread.held.some(callsTool) ? 'tool_use' : null);

  function noteText(note: Raw): string {
    const task = text(note.task_id) ?? '';
    const agent = agents.get(task);
    const ended = note.status === 'completed' ? 'finished' : note.status === 'stopped' ? 'was stopped' : 'failed';
    const tag = (name: string, value: unknown): string => (text(value) === undefined ? '' : `<${name}>${String(value)}</${name}>\n`);
    return `<task-notification>\n${tag('task-id', task)}${tag('tool-use-id', note.tool_use_id)}${tag('output-file', note.output_file)}${tag('status', note.status)}${tag('summary', agent === undefined ? note.summary : `Agent "${agent.description ?? 'agent'}" ${ended}`)}${agent === undefined ? '' : tag('result', threads.get(task)?.said)}</task-notification>`;
  }

  function writeNotes(): void {
    for (const [task, note] of notes) write(mainThread, { type: 'user', uuid: madeId(`note:${task}:${String(note.uuid)}`), timestamp: timeOf(note), message: { role: 'user', content: noteText(note) }, origin: { kind: 'task-notification' } });
    notes.clear();
  }

  function writeOutputs(): void {
    for (const raw of outputs.splice(0)) writeUser(mainThread, raw, wordsOf(raw));
  }

  function takeUser(raw: Raw): void {
    const thread = threadOf(raw);
    settle(thread);
    const words = wordsOf(raw);
    if (thread === mainThread && raw.isReplay === true && commandOutput.test(words)) {
      outputs.push(raw);
      return;
    }
    if (thread === mainThread && !commandName.test(words)) writeOutputs();
    if (thread !== mainThread && blocksOf(raw).some((block) => block.type === 'tool_result')) startThread(thread);
    writeUser(thread, raw, words);
    if (thread === mainThread) writeOutputs();
  }

  function writeUser(thread: Thread, raw: Raw, words: string): void {
    const uuid = text(raw.uuid) ?? '';
    const facts = promptFacts.get(uuid);
    promptFacts.delete(uuid);
    const origin = object(raw.origin) ?? object(facts?.origin) ?? undefined;
    const pastes = facts?.inline_pastes;
    const answers = blocksOf(raw).some((block) => block.type === 'tool_result');
    const ended = answers ? text(object(raw.tool_use_result)?.agentId) : undefined;
    if (ended !== undefined && threads.has(ended) && !background.has(ended)) flush(threadOfAgent(ended), 'end_turn');
    const prompt = thread === mainThread && !answers && raw.isSynthetic !== true && !notPrompt.test(words);
    if (prompt && open && raw.isReplay === true) {
      const note = origin?.kind === 'task-notification';
      if (note) notes.delete(/<task-id>([^<]*)<\/task-id>/.exec(words)?.[1] ?? '');
      write(thread, { type: 'attachment', uuid: madeId(`queued:${uuid}`), timestamp: timeOf(raw), attachment: { type: 'queued_command', prompt: object(raw.message)?.content, commandMode: note ? 'task-notification' : 'prompt', source_uuid: uuid, origin: origin ?? { kind: 'human' } }, inline_pastes: pastes });
      return;
    }
    const summary = summaryNext && raw.isSynthetic === true;
    write(thread, {
      type: 'user',
      uuid,
      timestamp: timeOf(raw),
      message: raw.message,
      toolUseResult: raw.tool_use_result,
      origin,
      inline_pastes: pastes,
      ...(summary ? { isCompactSummary: true, isVisibleInTranscriptOnly: true } : raw.isSynthetic === true && !interrupted.test(words) ? { isMeta: true } : {}),
    });
    if (summary) summaryNext = false;
    if (prompt) open = true;
  }

  function takeSent(uuid: string): void {
    const raw = sent.get(uuid);
    if (raw === undefined || taken.has(uuid) || /^\s*\//.test(wordsOf(raw))) return;
    taken.add(uuid);
    sent.delete(uuid);
    takeUser({ type: 'user', uuid, timestamp: raw.timestamp, message: raw.message, isReplay: true });
  }

  function takeSystem(raw: Raw): void {
    const task = text(raw.task_id) ?? '';
    if (raw.subtype === 'init') {
      version = text(raw.claude_code_version) ?? version;
      for (const uuid of Array.isArray(raw.user_message_uuids) ? raw.user_message_uuids : []) takeSent(String(uuid));
    } else if (raw.subtype === 'compact_boundary') {
      settle(mainThread);
      const facts = object(raw.compact_metadata) ?? {};
      summaryNext = true;
      write(mainThread, { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', uuid: raw.uuid, timestamp: timeOf(raw), compactMetadata: { trigger: facts.trigger, preTokens: facts.pre_tokens, postTokens: facts.post_tokens, durationMs: facts.duration_ms } });
    } else if (raw.subtype === 'task_started') {
      if (raw.is_backgrounded === true) background.add(task);
      if (raw.task_type === 'local_agent') meet(task, { type: text(raw.subagent_type), description: text(raw.description), call: text(raw.tool_use_id), parent: text(raw.parent_task_id), prompt: text(raw.prompt), startedAt: timeOf(raw) });
    } else if (raw.subtype === 'task_updated') {
      if (object(raw.patch)?.is_backgrounded === true) background.add(task);
    } else if (raw.subtype === 'task_notification') {
      if (agents.has(task)) flush(threadOfAgent(task), 'end_turn');
      if (background.delete(task) && raw.skip_transcript !== true) notes.set(task, raw);
    }
  }

  function takeAssistant(raw: Raw): void {
    const thread = threadOf(raw);
    const id = text(object(raw.message)?.id) ?? null;
    if (thread.heldId !== id) settle(thread);
    if (thread === mainThread) {
      writeOutputs();
      if (!open) writeNotes();
      open = true;
    } else startThread(thread);
    thread.held.push(raw);
    thread.heldId = id;
    if (failed(raw)) flush(thread, null);
    else if (thread !== mainThread && callsTool(raw)) flush(thread, 'tool_use');
  }

  return {
    file: main,
    reached: (uuid) => promptFacts.has(uuid) || taken.has(uuid),
    lines: () => count,
    lastAt: () => lastAt,
    sent(line) {
      const raw = line.startsWith('{"type":"user"') ? parsed(line) : null;
      const uuid = text(raw?.uuid);
      if (raw !== null && uuid !== undefined && !taken.has(uuid)) sent.set(uuid, raw);
    },
    take(line) {
      const raw = parsed(line);
      const uuid = text(raw?.uuid);
      if (uuid !== undefined && raw?.type !== 'prompt-facts') sent.delete(uuid);
      if (raw === null || (uuid !== undefined && taken.has(uuid))) return;
      if (raw.type === 'prompt-facts') {
        promptFacts.set(uuid ?? '', raw);
        if (uuid !== undefined && raw.message !== undefined) sent.set(uuid, raw);
        return;
      }
      if (uuid !== undefined) taken.add(uuid);
      if (raw.type === 'assistant') takeAssistant(raw);
      else if (raw.type === 'user') takeUser(raw);
      else if (raw.type === 'system') takeSystem(raw);
      else if (raw.type === 'result') {
        flush(mainThread, mainThread.held.some(callsTool) ? 'tool_use' : (text(raw.stop_reason) ?? (raw.subtype === 'success' ? 'end_turn' : null)));
        writeOutputs();
        open = false;
      } else if (raw.type === 'stream_event') {
        const event = object(raw.event);
        if (event?.type === 'message_delta') flush(threadOf(raw), text(object(event.delta)?.stop_reason) ?? null, object(event.usage));
      }
    },
    end() {
      for (const thread of threads.values()) settle(thread);
      writeOutputs();
      open = false;
    },
    replay(listener) {
      for (const { file } of threads.values()) {
        const body = Buffer.from(memoryText(file.path));
        const reading = createReading();
        readBuffer(body, reading, file.agentId === undefined ? options.sentPrompts() : undefined);
        listener({ type: 'lines', file, from: 0, to: body.length, lines: reading.lines.map(({ sidePath: _sidePath, ...item }) => item), customTitles: [], aiTitles: [], queue: [] });
      }
    },
    remove() {
      removeMemoryFiles(options.folder);
      options.emit({ type: 'gone', file: mainThread.file });
    },
  };
}
