import { expect, test } from 'vitest';
import { jumpOf } from './chat.ts';

test('each target of "open a Session at a target" gives one jump of the chat view, and a search hit gives a Find query', () => {
  expect(jumpOf('line-1')).toEqual({ target: 'line-1' });
  expect(jumpOf({ kind: 'message', uuid: 'r1' })).toEqual({ target: 'r1' });
  expect(jumpOf({ kind: 'prompt', uuid: 'p1' })).toEqual({ target: 'p1' });
  expect(jumpOf({ kind: 'notice', uuid: 'n1' })).toEqual({ target: 'n1' });
  expect(jumpOf({ kind: 'turn', uuid: 'p3' })).toEqual({ target: 'turn:p3' });
  expect(jumpOf({ kind: 'tool', toolUseId: 'toolu_13' })).toEqual({ target: 'item:toolu_13' });
  expect(jumpOf({ kind: 'card' })).toEqual({ target: ':end' });
  expect(jumpOf({ kind: 'hit', query: '"cache test"' })).toEqual({ find: '"cache test"' });
  expect(jumpOf({ kind: 'hit', query: 'cache', uuid: 'r2' })).toEqual({ find: 'cache', target: 'r2' });
});
