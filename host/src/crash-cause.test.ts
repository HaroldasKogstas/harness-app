import { expect, test } from 'vitest';
import { crashCause } from './crash-cause.ts';

const settings = 'C:\\demo\\settings.json';

test('the rescue page says in plain words why the engine server cannot start: the newest cause in its log', () => {
  expect(crashCause('Error: listen EADDRINUSE: address already in use 127.0.0.1:47999\n    at Server', settings)).toBe(` Another program uses port 47999. Close that program, or set another "port" in ${settings}, then click Retry.`);
  expect(crashCause('Error: ENOSPC: no space left\nError: listen EACCES: permission denied 127.0.0.1:50000', settings)).toContain('Windows keeps port 50000');
  expect(crashCause('listen EADDRINUSE: address already in use 127.0.0.1:47999\nError: database or disk is full', settings)).toContain('The disk is full.');
  expect(crashCause('Error: database disk image is malformed', settings)).toContain('is damaged. Rename it, then click Retry');
  expect(crashCause('Error: attempt to write a readonly database', settings)).toContain('Take "Read-only" away');
  expect(crashCause('Error: database is locked', settings)).toContain('Another program holds side-store.db');
  expect(crashCause('TypeError: made up', settings)).toBe('');
});
