import type { ContentBlock, LiveEvent, TranscriptLine, TurnStart } from '@harness/extension-api';
import { plainMarkdown } from '@harness/protocol/plain';
import { apiErrorText, createTurnStepper, isPingLine } from '../transcript/rules.ts';
import { waitText } from '../wait-text.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;

export type LineEvents = {
  step(line: Line): LiveEvent[];
  end(at: number): LiveEvent | null;
  cut(at: number): LiveEvent | null;
  start(): TurnStart;
  turn(): string | null;
  callText(id: string): string | undefined;
};

export const firstLine = (value: string): string => value.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

const textOf = (content: Line['content']): string =>
  typeof content === 'string' ? content : (content ?? []).flatMap((block: ContentBlock) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('\n');

const tag = (text: string, name: string): string | null => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim() ?? null;

function commandOf(text: string): string {
  const name = tag(text, 'command-name') ?? firstLine(text);
  const args = tag(text, 'command-args');
  return args === null || args === '' ? name : `${name} ${firstLine(args)}`;
}

function startOf(line: Line): TurnStart {
  if (line.kind === 'task-notification') {
    const text = textOf(line.content);
    return text.includes('<event>') && !text.includes('<status>') ? 'monitor' : 'task';
  }
  const starts: Partial<Record<Line['kind'], TurnStart>> = { prompt: 'prompt', command: 'command', peer: 'handback', 'cross-session': 'message', scheduled: 'scheduled', 'auto-continuation': 'other', coordinator: 'other' };
  return starts[line.kind] ?? 'unknown';
}

function callTextOf(block: ContentBlock): string | null {
  const input = (block.input ?? {}) as { questions?: Array<{ question?: unknown }>; plan?: unknown };
  if (block.name === 'AskUserQuestion' && typeof input.questions?.[0]?.question === 'string') return firstLine(input.questions[0].question);
  if (block.name === 'ExitPlanMode' && typeof input.plan === 'string') return plainMarkdown(firstLine(input.plan)) || null;
  return typeof block.name === 'string' ? waitText(block.name, input as Record<string, unknown>) : null;
}

export function createLineEvents(sessionId: string): LineEvents {
  const stepper = createTurnStepper();
  const starts = new Map<string, TurnStart>();
  const calls = new Map<string, string>();
  let start: TurnStart = 'unknown';
  let turn: string | null = null;
  let reply = '';
  let quiet = false;

  const finished = (at: number, key?: string): LiveEvent => ({ type: 'finished', sessionId, at, text: reply, tasks: 0, start, ...(key === undefined ? {} : { key }), ...(turn === null ? {} : { target: turn }) });

  return {
    step(line) {
      if (line.isSidechain === true) return [];
      const parsed = Date.parse(line.timestamp ?? '');
      const at = Number.isFinite(parsed) ? parsed : Date.now();
      const events: LiveEvent[] = [];
      const ping = isPingLine(line);
      if (line.kind === 'prompt' && !ping) events.push({ type: 'prompt', sessionId, at, text: firstLine(textOf(line.content)), key: line.uuid });
      if (line.kind === 'command') events.push({ type: 'prompt', sessionId, at, text: commandOf(textOf(line.content)), key: line.uuid });
      starts.set(line.uuid, startOf(line));
      const moves = stepper.step(line);
      const opened = moves.find((move) => move.move === 'open');
      if (opened !== undefined && opened.move === 'open') {
        start = starts.get(opened.lines[0] ?? '') ?? 'unknown';
        turn = opened.lines[0] ?? null;
        quiet = ping;
        starts.clear();
        calls.clear();
        reply = '';
      }
      if (line.kind === 'reply') {
        const text = firstLine(textOf(line.content));
        if (text !== '') reply = text;
        for (const block of Array.isArray(line.content) ? line.content : []) {
          const call = block.type === 'tool_use' && typeof block.id === 'string' ? callTextOf(block) : null;
          if (call !== null) calls.set(block.id as string, call);
        }
      }
      for (const move of moves) {
        if (move.move !== 'end') continue;
        if (move.endedBy === 'reply' && !quiet) events.push(finished(at, line.uuid));
        if (move.endedBy === 'api-error' && !quiet) events.push({ type: 'error', sessionId, at, text: firstLine(apiErrorText(textOf(line.content))) || `API error: ${String(line.error ?? line.apiErrorStatus ?? 'unknown')}`, key: line.uuid });
      }
      return line.forkedFrom === undefined ? events : [];
    },
    end(at) {
      if (!stepper.isOpen()) return null;
      stepper.close();
      return quiet ? null : finished(at);
    },
    cut(at) {
      if (!stepper.isOpen()) return null;
      stepper.close();
      return { type: 'error', sessionId, at, text: 'Claude Code stopped during the Turn.' };
    },
    start: () => start,
    turn: () => turn,
    callText: (id) => calls.get(id),
  };
}
