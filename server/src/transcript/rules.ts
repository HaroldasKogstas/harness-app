import type { LineKind, Turn, TranscriptLine } from '@harness/extension-api';
import { isPingContent } from '@harness/protocol/keep-warm';

type RuleLine = Pick<TranscriptLine, 'kind' | 'stopReason' | 'content'>;

export const turnStarts = new Set<LineKind>(['prompt', 'peer', 'cross-session', 'scheduled', 'auto-continuation', 'coordinator', 'user']);

export const isPingLine = (line: { kind: LineKind; content?: unknown }): boolean => (line.kind === 'prompt' || line.kind === 'user') && isPingContent(line.content);

const plainly: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Agent terminated early due to an API error: (?:API Error: (?:\d{3} )?)?/, ''],
  [/^API Error: Claude's response exceeded the \d+ output token maximum\.[\s\S]*$/, 'The answer is cut, because it reached its maximum length. Ask Claude to go on.'],
  [/^Failed to authenticate(?:\. API Error: 401 |: )[\s\S]*$/, 'Your sign-in is no longer valid.'],
  [/^API Error: (?=[^\n]*\bsafeguards flagged\b)/, ''],
  [/\n+(?:Request|Message) ID: \S+/g, ''],
  [/\s*\(error type [^()]*\)$/, ''],
];

export const apiErrorText = (text: string): string => plainly.reduce((said, [pattern, words]) => said.replace(pattern, words), withoutJson(text));

function withoutJson(text: string): string {
  const at = text.indexOf('{');
  if (at < 0) return text;
  try {
    const { error, message } = JSON.parse(text.slice(at)) as { error?: { message?: unknown }; message?: unknown };
    const said = error?.message ?? message;
    return typeof said === 'string' && said !== '' ? `${text.slice(0, at)}${said}` : text;
  } catch {
    return text;
  }
}

export const lostParent = (line: Pick<TranscriptLine, 'parent' | 'isSidechain'>, has: (uuid: string) => boolean): boolean =>
  line.isSidechain !== true && line.parent !== null && !has(line.parent);

export function endOf(line: Pick<TranscriptLine, 'kind' | 'stopReason'>): Turn['endedBy'] {
  if (line.kind === 'reply' && (line.stopReason === 'end_turn' || line.stopReason === 'stop_sequence')) return 'reply';
  if (line.kind === 'api-error' || line.kind === 'interrupt') return line.kind;
  return null;
}

export function pendingStep(kind: LineKind, pending: boolean): 'start' | 'clear' | 'keep' {
  if (kind === 'command' || (kind === 'task-notification' && !pending)) return 'start';
  return kind === 'command-output' ? 'clear' : 'keep';
}

export const toolUsesOf = (line: RuleLine): Array<{ id: string; name: string }> =>
  Array.isArray(line.content) ? line.content.flatMap((block) => (block.type === 'tool_use' && typeof block.id === 'string' ? [{ id: block.id, name: typeof block.name === 'string' ? block.name : '' }] : [])) : [];

export function callsOf(line: RuleLine, type: 'tool_use' | 'tool_result'): string[] {
  if (!Array.isArray(line.content)) return [];
  const key = type === 'tool_use' ? 'id' : 'tool_use_id';
  return line.content.filter((block) => block.type === type && typeof block[key] === 'string').map((block) => block[key] as string);
}

export type GroupLine = { aside: boolean; parent: string | null; messageId?: string; results: readonly string[] };

export type GroupLookup = {
  line(uuid: string): GroupLine | undefined;
  messageOfCall(callId: string): string | undefined;
  blocks(messageId: string): readonly string[];
  results(messageId: string): readonly string[];
};

export function replyGroupOf(leaf: string, lookup: GroupLookup): string[] {
  let line = lookup.line(leaf);
  while (line?.aside === true && line.parent !== null) line = lookup.line(line.parent);
  const message = line?.messageId ?? line?.results.map((id) => lookup.messageOfCall(id)).find((item) => item !== undefined);
  if (message === undefined) return [leaf];
  return [leaf, ...lookup.blocks(message), ...lookup.results(message)];
}

export function newestUnder(starts: readonly string[], children: (uuid: string) => readonly string[], order: (uuid: string) => number): string {
  let newest = starts[0] ?? '';
  const stack = [...starts];
  const visited = new Set(stack);
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (order(next) > order(newest)) newest = next;
    for (const child of children(next)) {
      if (!visited.has(child)) {
        visited.add(child);
        stack.push(child);
      }
    }
  }
  return newest;
}

export type TurnLine = Pick<TranscriptLine, 'uuid' | 'kind' | 'stopReason' | 'promptSource' | 'messageId'>;

export type TurnMove = { move: 'cut' } | { move: 'open'; lines: string[] } | { move: 'join' } | { move: 'extend' } | { move: 'end'; endedBy: NonNullable<Turn['endedBy']> };

export type TurnStepper = { step(line: TurnLine): TurnMove[]; isOpen(): boolean; close(): void };

export function createTurnStepper(): TurnStepper {
  let open = false;
  let pending: string[] = [];
  let lastEnd: string | undefined;
  return {
    isOpen: () => open,
    close() {
      open = false;
      lastEnd = undefined;
    },
    step(line) {
      const moves: TurnMove[] = [];
      if (open && line.kind === 'prompt') {
        moves.push({ move: 'cut' });
        open = false;
        lastEnd = undefined;
      }
      if (open) {
        moves.push({ move: 'join' });
      } else if (turnStarts.has(line.kind)) {
        moves.push({ move: 'open', lines: [line.uuid] });
        pending = [];
        open = true;
      } else if (line.kind === 'reply' && line.messageId !== undefined && line.messageId === lastEnd) {
        moves.push({ move: 'extend' });
        return moves;
      } else if (line.kind === 'reply' || line.kind === 'api-error' || (line.kind === 'interrupt' && pending.length > 0)) {
        moves.push({ move: 'open', lines: [...pending, line.uuid] });
        pending = [];
        open = true;
      } else {
        const step = pendingStep(line.kind, pending.length > 0);
        if (step === 'start') pending = [line.uuid];
        else if (step === 'clear') pending = [];
        else if (pending.length > 0) pending.push(line.uuid);
        return moves;
      }
      const endedBy = endOf(line);
      if (endedBy !== null) {
        moves.push({ move: 'end', endedBy });
        open = false;
        lastEnd = line.messageId;
      }
      return moves;
    },
  };
}
