import { expect, test } from 'vitest';
import { sessionGuard } from './sessions.ts';

test('rename, the rewind, Move to terminal, and Delete are off while the Session is open elsewhere or in the Terminal fallback, with the reason', () => {
  expect(sessionGuard(null, false)('rename')).toEqual({ on: true });
  expect(sessionGuard({ program: 'app', status: 'busy', waitingFor: null }, false)('delete')).toEqual({ on: false, reason: 'The Claude app has this Session open' });
  expect(sessionGuard({ program: 'cli', status: 'idle', waitingFor: null }, false)('rewind')).toEqual({ on: false, reason: 'A CLI has this Session open' });
  expect(sessionGuard(null, true)('move-to-terminal')).toEqual({ on: false, reason: 'The Session runs in the terminal pane' });
});
