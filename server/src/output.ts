import type { OutputEvent, OutputEvents } from '@harness/extension-api';
import { callEach } from './listeners.ts';

type Raw = Readonly<Record<string, unknown>>;
type BodyOf<E> = E extends unknown ? Omit<E, 'sessionId' | 'at'> : never;
type Body = BodyOf<OutputEvent>;

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);

export function deltaText(delta: unknown): string {
  const raw = record(delta);
  const text = raw.type === 'text_delta' ? raw.text : raw.type === 'thinking_delta' ? raw.thinking : raw.type === 'input_json_delta' ? raw.partial_json : undefined;
  return typeof text === 'string' ? text : '';
}

function streamOf(event: Raw): Body[] {
  if (event.type === 'message_start') return [{ kind: 'message' }];
  if (event.type === 'message_delta') {
    const usage = record(event.usage);
    const thinking = record(usage.output_tokens_details).thinking_tokens;
    return typeof usage.output_tokens === 'number' ? [{ kind: 'tokens', tokens: usage.output_tokens, ...(typeof thinking === 'number' ? { thinking } : {}) }] : [];
  }
  if (event.type === 'content_block_start') {
    const type = record(event.content_block).type;
    return type === 'thinking' || type === 'redacted_thinking' ? [{ kind: 'thinking', open: true }] : [];
  }
  if (event.type === 'content_block_stop') return [{ kind: 'thinking', open: false }];
  if (event.type !== 'content_block_delta') return [];
  const text = deltaText(event.delta);
  return text.length > 0 ? [{ kind: 'chars', chars: text.length }] : [];
}

export function outputOf(message: unknown): Body[] {
  const raw = record(message);
  if (raw.type === 'result') return [{ kind: 'end' }];
  if (raw.type === 'system' && raw.subtype === 'session_state_changed' && raw.state === 'running') return [{ kind: 'running' }];
  if (raw.type === 'system' && raw.subtype === 'status') return [{ kind: 'compacting', open: raw.status === 'compacting' }];
  if (raw.type === 'system' && raw.subtype === 'thinking_tokens' && typeof raw.estimated_tokens_delta === 'number' && raw.estimated_tokens_delta > 0) return [{ kind: 'estimate', tokens: raw.estimated_tokens_delta }];
  if (raw.parent_tool_use_id !== null && raw.parent_tool_use_id !== undefined) return [];
  if (raw.type === 'stream_event') return streamOf(record(raw.event));
  const blocks = list(record(raw.message).content);
  const id = (value: unknown): { id?: string } => (typeof value === 'string' ? { id: value } : {});
  if (raw.type === 'assistant') return blocks.filter((block) => block.type === 'tool_use').map((block) => ({ kind: 'tool', name: String(block.name ?? ''), ...id(block.id) }));
  if (raw.type === 'user') return blocks.filter((block) => block.type === 'tool_result').map((block) => ({ kind: 'tool', name: null, ...id(block.tool_use_id) }));
  return [];
}

export function createOutput(): OutputEvents & { message(sessionId: string, message: unknown): void } {
  const listeners = new Set<(event: OutputEvent) => void>();
  return {
    message(sessionId, message) {
      if (listeners.size === 0) return;
      const at = Date.now();
      for (const body of outputOf(message)) callEach(listeners, [{ ...body, sessionId, at } as OutputEvent]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
