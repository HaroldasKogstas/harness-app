import { expect, test } from 'vitest';
import { outputOf } from './output.ts';

test('only the stream of the main agent gives a message event, so a Subagent never counts as the first token of the main agent', () => {
  const start = { type: 'stream_event', event: { type: 'message_start', message: {} } };
  expect(outputOf({ ...start, parent_tool_use_id: null })).toEqual([{ kind: 'message' }]);
  expect(outputOf({ ...start, parent_tool_use_id: 'toolu_1' })).toEqual([]);
  expect(outputOf({ type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'tool_use', name: 'Read' }] } })).toEqual([]);
});

test('each tool call and each tool result gives its own event with the id of the call', () => {
  expect(outputOf({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'x' }, { type: 'tool_use', id: 'a', name: 'Agent' }, { type: 'tool_use', id: 'b', name: 'Bash' }] } })).toEqual([
    { kind: 'tool', name: 'Agent', id: 'a' },
    { kind: 'tool', name: 'Bash', id: 'b' },
  ]);
  expect(outputOf({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'b' }] } })).toEqual([{ kind: 'tool', name: null, id: 'b' }]);
});
