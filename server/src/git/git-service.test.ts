import { afterEach, expect, test, vi } from 'vitest';
import type { GitFacts } from '@harness/extension-api';
import { gitService } from './git-service.ts';

afterEach(() => {
  vi.useRealTimers();
});

const facts: GitFacts = { branch: 'main', commit: null, worktree: null, added: 1, removed: 0 };

function fakeGit() {
  const events = new Map<string, () => void>();
  const stopped: string[] = [];
  const git = {
    facts: vi.fn(async () => facts),
    diff: vi.fn(async () => []),
    watch: vi.fn((folder: string, listener: () => void) => {
      events.set(folder, listener);
      return () => stopped.push(folder);
    }),
  };
  return { git, events, stopped };
}

test('100 reads of a watched folder with no file event start one git read, and a file event starts exactly one new read', async () => {
  const { git, events, stopped } = fakeGit();
  const service = gitService(git);
  const first = vi.fn();
  const second = vi.fn();
  const stopFirst = service.watch('C:\\work\\demo', first);
  const stopSecond = service.watch('C:\\work\\demo\\', second);
  expect(git.watch).toHaveBeenCalledTimes(1);

  for (let index = 0; index < 100; index++) expect(await service.facts('C:\\work\\demo')).toEqual(facts);
  await Promise.all(Array.from({ length: 100 }, () => service.diff('C:\\work\\demo', 'uncommitted')));
  expect(git.facts).toHaveBeenCalledTimes(1);
  expect(git.diff).toHaveBeenCalledTimes(1);

  events.get('C:\\work\\demo')?.();
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  await Promise.all(Array.from({ length: 100 }, () => service.facts('C:\\work\\demo')));
  expect(git.facts).toHaveBeenCalledTimes(2);

  stopFirst();
  expect(stopped).toEqual([]);
  stopSecond();
  expect(stopped).toEqual(['C:\\work\\demo']);
});

test('with no watch, a read is kept for 5 s and then read again', async () => {
  vi.useFakeTimers();
  const { git } = fakeGit();
  const service = gitService(git);

  for (let index = 0; index < 100; index++) await service.facts('C:\\work\\demo');
  expect(git.facts).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(4999);
  await service.facts('C:\\work\\demo');
  expect(git.facts).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2);
  await service.facts('C:\\work\\demo');
  expect(git.facts).toHaveBeenCalledTimes(2);
});
