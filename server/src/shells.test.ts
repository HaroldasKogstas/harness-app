import { expect, test } from 'vitest';
import type { CommandHandlers, CommandLink, CommandSpec, RunningCommand } from './host-link.ts';
import { createShells, shellKept, type ShellMessage, type ShellRows } from './shells.ts';

function fakeLink() {
  const runs = new Map<string, { spec: CommandSpec; handlers: CommandHandlers; killed: boolean }>();
  let listed: RunningCommand[] = [];
  const link: CommandLink = {
    spawn(spec, handlers) {
      const run = { spec, handlers, killed: false };
      runs.set(spec.id, run);
      return { kill: () => void (run.killed = true) };
    },
    attach(id, handlers) {
      const listedRun = listed.find((item) => item.id === id);
      const run = { spec: { id, session: listedRun?.session ?? '', label: listedRun?.label ?? '', command: '', args: [], cwd: listedRun?.cwd ?? '' }, handlers, killed: false };
      runs.set(id, run);
      return { kill: () => void (run.killed = true) };
    },
    list: async () => listed,
  };
  return { link, runs, list: (items: RunningCommand[]) => void (listed = items) };
}

function setup(respond = true) {
  const fake = fakeLink();
  const done: Array<[string, ShellMessage[]]> = [];
  const shells = createShells({ link: fake.link, shell: (command) => ({ command: 'bash.exe', args: ['-c', command] }), respond: () => respond, now: () => Date.parse('2026-11-07T10:00:00.000Z') });
  shells.onDone((sessionId, messages) => done.push([sessionId, messages]));
  const changes: Array<[string, ShellRows]> = [];
  shells.subscribe((sessionId, rows) => changes.push([sessionId, rows]));
  return { fake, shells, done, changes, only: () => [...fake.runs.values()][0] };
}

test('a ! command runs in the shell in the folder of the Session, its output streams into a live row, and its end sends the CLI form to the Engine', () => {
  const { shells, done, only } = setup();
  shells.start('s1', 'echo hi', 'C:\work\app');
  const run = only();
  expect(run?.spec).toMatchObject({ session: 's1', label: 'echo hi', command: 'bash.exe', args: ['-c', 'echo hi'], cwd: 'C:\work\app' });
  run?.handlers.output('stdout', 'hi\n');
  run?.handlers.output('stderr', 'warn\n');
  expect(shells.all()).toEqual({ s1: [{ id: run?.spec.id, command: 'echo hi', folder: 'C:\work\app', time: '2026-11-07T10:00:00.000Z', output: 'hi\nwarn\n', error: true }] });
  expect(shells.running('s1')).toBe(true);

  run?.handlers.exit(0, null);

  expect(done).toEqual([['s1', [{ text: '<bash-input>echo hi</bash-input>', query: false }, { text: '<bash-stdout>hi</bash-stdout><bash-stderr>warn</bash-stderr>', query: true }]]]);
  expect(shells.all()).toEqual({});
  expect(shells.running('s1')).toBe(false);
});

test('a command with a very long output keeps the start and the end of it, in the live row and in the message to the Engine, and the window gets few updates', () => {
  const { shells, done, changes, only } = setup();
  shells.start('s1', 'npm test', 'C:\\work');
  const lines = Array.from({ length: 20_000 }, (_, index) => `line ${index}\n`);
  for (const line of lines) only()?.handlers.output('stdout', line);
  const whole = lines.join('');

  const row = shells.all().s1?.[0]?.output ?? '';
  expect(row.startsWith(whole.slice(0, shellKept))).toBe(true);
  expect(row.endsWith(whole.slice(-shellKept))).toBe(true);
  expect(row).toContain(`… ${(whole.length - 2 * shellKept).toLocaleString('en-US')} characters left out …`);
  only()?.handlers.exit(0, null);
  expect(done[0]?.[1][1]?.text.length).toBeLessThan(2 * shellKept + 200);
  expect(changes.length).toBeLessThan(200);
});

test('with respondToBashCommands false, and after Esc, the output goes to the Engine with no reply', () => {
  const quiet = setup(false);
  quiet.shells.start('s1', 'ls', 'C:\work');
  quiet.only()?.handlers.output('stdout', 'a.txt\n');
  quiet.only()?.handlers.exit(0, null);
  expect(quiet.done[0]?.[1].map((message) => message.query)).toEqual([false, false]);

  const stopped = setup();
  stopped.shells.start('s1', 'sleep 60', 'C:\work');
  stopped.shells.stop('s1');
  expect(stopped.only()?.killed).toBe(true);
  stopped.only()?.handlers.exit(1, null);
  expect(stopped.done[0]?.[1]).toEqual([{ text: '<bash-input>sleep 60</bash-input>', query: false }, { text: '<bash-stdout></bash-stdout><bash-stderr></bash-stderr>', query: false }]);
});

test('after an engine server restart, the running commands come back from the Session host with all their output, and their end still goes to the Engine', async () => {
  const { fake, shells, done, only } = setup();
  fake.list([{ id: 'c1', session: 's1', label: 'npm test', cwd: 'C:\work', pid: 42, startedAt: Date.parse('2026-11-07T09:59:00.000Z'), exited: false }]);

  await shells.reattach();
  only()?.handlers.output('stdout', '1 passed\n');

  expect(shells.all()).toEqual({ s1: [{ id: 'c1', command: 'npm test', folder: 'C:\work', time: '2026-11-07T09:59:00.000Z', output: '1 passed\n', error: false }] });
  only()?.handlers.exit(0, null);
  expect(done).toEqual([['s1', [{ text: '<bash-input>npm test</bash-input>', query: false }, { text: '<bash-stdout>1 passed</bash-stdout><bash-stderr></bash-stderr>', query: true }]]]);
});
