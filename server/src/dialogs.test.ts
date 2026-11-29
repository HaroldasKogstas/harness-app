import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createDialogs } from './dialogs.ts';
import { migrations } from './migrations.ts';
import type { DialogChange } from './session.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import type { CliRun, TerminalEvent } from './terminals.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-dialogs-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function setup() {
  const runs: Array<{ owner: string; cli: CliRun }> = [];
  const opened: string[] = [];
  const listeners = new Set<(event: TerminalEvent) => void>();
  const applied: Array<[string, DialogChange]> = [];
  const signIns: number[] = [];
  const links: Array<[string, string]> = [];
  const moves: Array<[string, string]> = [];
  const engine = (sessionId: string) => ({ afterDialog: async (change: DialogChange) => void applied.push([sessionId, change]) });
  const dialogs = createDialogs({
    db: store.db,
    cli: { command: 'C:\\engines\\2.1.316\\claude.exe', args: [] },
    home: 'C:\\Users\\me',
    folderOf: (sessionId) => `C:\\work\\${sessionId}`,
    terminals: {
      run: (owner, cli) => {
        runs.push({ owner, cli });
        return `term-${runs.length}`;
      },
      setOpen: (owner) => void opened.push(owner),
      subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      link: (id, url) => void links.push([id, url]),
      move: (id, owner) => void moves.push([id, owner]),
    },
    engines: { get: (sessionId) => (sessionId === 's1' || sessionId === 's2' ? engine(sessionId) : undefined), ids: () => ['s1', 's2'] },
    onSignIn: () => void signIns.push(signIns.length),
  });
  const end = (id: string, code: number | null): void => {
    for (const listener of listeners) listener({ type: 'ended', id, code });
  };
  const output = (id: string, data: string): void => {
    for (const listener of listeners) listener({ type: 'output', id, data });
  };
  return { dialogs, runs, opened, applied, end, output, signIns, links, moves };
}

const dialogIds = (): string[] => store.db.prepare('SELECT session_id FROM dialog_runs').all().map((row) => String(row.session_id));

test('a dialog command runs the CLI with a new Session ID in the folder of the Session, records that ID, opens the pane, and keeps the CLI from updating itself', () => {
  const { dialogs, runs, opened } = setup();

  dialogs.run('plugin', { sessionId: 's1' });

  const id = dialogIds()[0] ?? '';
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(runs).toEqual([{ owner: 's1', cli: { command: 'C:\\engines\\2.1.316\\claude.exe', args: ['--session-id', id, '/plugin'], name: '/plugin', folder: 'C:\\work\\s1', env: { DISABLE_AUTOUPDATER: '1' } } }]);
  expect(opened).toEqual(['s1']);
});

test('Sign in, Sign out, and MCP Sign in run their subcommands and make no Session; a run from the Settings page starts in the home folder', () => {
  const { dialogs, runs, opened } = setup();

  dialogs.run('login', { sessionId: null });
  dialogs.run('logout', { sessionId: 's1' });
  dialogs.run('mcp-login', { sessionId: 's1', server: 'docs' });

  expect(runs.map(({ owner, cli }) => [owner, cli.args, cli.name, cli.folder])).toEqual([
    ['settings', ['auth', 'login'], 'Sign in', 'C:\\Users\\me'],
    ['s1', ['auth', 'logout'], 'Sign out', 'C:\\work\\s1'],
    ['s1', ['mcp', 'login', 'docs'], 'Sign in to docs', 'C:\\work\\s1'],
  ]);
  expect(dialogIds()).toEqual([]);
  expect(opened).toEqual(['settings', 's1', 's1']);
});

test('when a run ends, its change goes to the Engine: a reload of plugins and skills, a reconnect of the MCP server, or a new login check for every Engine after a Sign in from the Settings page', async () => {
  const { dialogs, applied, end, signIns } = setup();
  const plugin = dialogs.run('plugin', { sessionId: 's1' });
  const mcp = dialogs.run('mcp-login', { sessionId: 's2', server: 'docs' });
  const login = dialogs.run('login', { sessionId: null });
  const other = 'term-other';

  end(plugin, null);
  end(mcp, 0);
  end(login, 0);
  end(other, 0);
  end(plugin, 0);
  await Promise.resolve();

  expect(applied).toEqual([
    ['s1', { kind: 'reload' }],
    ['s2', { kind: 'mcp', server: 'docs' }],
    ['s1', { kind: 'login' }],
    ['s2', { kind: 'login' }],
  ]);
  expect(signIns).toEqual([0]);
});

test('one Sign in runs at a time: a second Sign in moves the open sign-in Terminal to its place and shows it, and after the end a new one starts', () => {
  const { dialogs, runs, opened, moves, end } = setup();
  const events: unknown[] = [];
  dialogs.subscribe((event) => void events.push(event));

  const first = dialogs.run('login', { sessionId: 's1' });
  const again = dialogs.run('login', { sessionId: null });
  end(first, 1);
  const next = dialogs.run('login', { sessionId: 's1' });

  expect(again).toBe(first);
  expect(next).not.toBe(first);
  expect(runs.map((item) => item.owner)).toEqual(['s1', 's1']);
  expect(moves).toEqual([[first, 'settings']]);
  expect(opened).toEqual(['s1', 'settings', 's1']);
  expect(events).toEqual([{ type: 'show', id: first }, { type: 'end', ok: false }]);
});

test('the sign-in Terminal takes the link of its output once, and its end says whether the sign-in worked', () => {
  const { dialogs, links, output, end } = setup();
  const events: unknown[] = [];
  dialogs.subscribe((event) => void events.push(event));
  const url = 'https://claude.com/cai/oauth/authorize?code=true&state=s1';

  const id = dialogs.run('login', { sessionId: 's1' });
  output(id, "Opening browser to sign in…\r\nIf the browser didn't open, visit: \x1b]8;id=1;");
  output(id, `${url}\x1b\\${url}\x1b]8;;\x1b\\\r\n`);
  output(id, `Paste code here if prompted > ${url}x`);
  output('term-other', 'https://example.test/other');
  end(id, 0);

  expect(links).toEqual([[id, url]]);
  expect(events).toEqual([{ type: 'end', ok: true }]);
});
