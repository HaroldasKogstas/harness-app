import { expect, test } from 'vitest';
import type { Subagent, TranscriptLine } from '@harness/extension-api';
import { laneOf } from './lanes.ts';

test('a Subagent of 200,000 lines with no totalDurationMs gives its time from the first to the last line', () => {
  const start = Date.UTC(2026, 9, 2, 12, 0, 0);
  const lines = Array.from({ length: 200_000 }, (_, index): TranscriptLine => ({ uuid: `s${index}`, parent: null, type: 'assistant', kind: 'reply', sidePath: false, content: [], timestamp: new Date(start + index * 1000).toISOString() }));
  const subagent = { agentId: 'x1', agentType: 'Explore', toolUseId: 't1', description: null, file: 'agent-x1.jsonl', lines } as unknown as Subagent;

  expect(laneOf(subagent, { input: {}, meta: { status: 'async_launched' }, running: false, tokens: null, context: null }).ms).toBe(199_999_000);
});
