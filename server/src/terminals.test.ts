import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { moveSessionRows, openSideStore, type SideStore } from './side-store.ts';
import { createTerminals, shellCommand, type ChannelEvents, type TerminalLink, type TerminalRequest } from './terminals.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-terminals-'));
  store = openSideStore(tmp, migrations);
});

afterEach(async () => {
  store.close();
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

type Fake = { link: TerminalLink; spawned: TerminalRequest[]; attached: string[]; events: Map<string, ChannelEvents>; calls: string[]; running: Array<{ terminal: string; session: string; code: number | null; busy?: boolean }> };

function fakeLink(): Fake {
  const fake: Fake = {
    spawned: [],
    attached: [],
    events: new Map(),
    calls: [],
    running: [],
    link: {
      spawn(request, events) {
        fake.spawned.push(request);
        fake.events.set(request.terminal, events);
        return channel(request.terminal);
      },
      attach(terminal, events) {
        fake.attached.push(terminal);
        fake.events.set(terminal, events);
        return channel(terminal);
      },
      list: async () => fake.running.map((item) => ({ ...item, pid: 1, busy: item.busy ?? false })),
    },
  };
  const channel = (terminal: string) => ({
    input: (data: string) => void fake.calls.push(`${terminal} input ${data}`),
    resize: (cols: number, rows: number) => void fake.calls.push(`${terminal} resize ${cols}x${rows}`),
    stop: () => void fake.calls.push(`${terminal} stop`),
    sleep: () => void fake.calls.push(`${terminal} sleep`),
    owner: (session: string) => void fake.calls.push(`${terminal} owner ${session}`),
    pause: () => void fake.calls.push(`${terminal} pause`),
    resume: () => void fake.calls.push(`${terminal} resume`),
  });
  return fake;
}

const folderOf = (sessionId: string): string => `C:\\work\\${sessionId}`;

describe('Terminals of the engine server', () => {
  test('a new Terminal starts the shell in the folder of the Session, the side store keeps it, and its output streams and stays for a replay', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const seen: string[] = [];
    terminals.subscribe((event) => seen.push(event.type === 'output' ? `${event.id}:${event.data}` : event.type));

    const id = terminals.start('s1', 'git-bash', { cols: 80, rows: 20 });
    fake.events.get(id)?.output('hello ');
    fake.events.get(id)?.output('world');

    expect(fake.spawned).toEqual([{ terminal: id, session: 's1', command: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['--login', '-i'], cwd: 'C:\\work\\s1', cols: 80, rows: 20 }]);
    expect(terminals.state().terminals).toEqual([{ id, sessionId: 's1', shell: 'git-bash', folder: 'C:\\work\\s1', name: 'Git Bash', code: null, asleep: false }]);
    expect(seen).toEqual(['state', `${id}:hello `, `${id}:world`]);
    expect(terminals.output(id)).toBe('hello world');
    terminals.input(id, 'ls\r');
    terminals.resize(id, 90, 30);
    expect(fake.calls).toEqual([`${id} input ls\r`, `${id} resize 90x30`]);
  });

  test('PowerShell and Command Prompt start from the Windows folder', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', systemRoot: 'C:\\Windows' });

    terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    terminals.start('s1', 'cmd', { cols: 80, rows: 20 });

    expect(fake.spawned.map((request) => [request.command, request.args])).toEqual([
      ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', ['-NoLogo']],
      ['C:\\Windows\\System32\\cmd.exe', []],
    ]);
  });

  test('a program that ends with code 0 closes its Terminal, any other code keeps it with the code, and × closes it', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const done = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    const failed = terminals.start('s1', 'cmd', { cols: 80, rows: 20 });

    fake.events.get(done)?.exit(0);
    fake.events.get(failed)?.exit(2);

    expect(terminals.state().terminals.map((terminal) => [terminal.id, terminal.code])).toEqual([[failed, 2]]);
    expect(fake.calls).toEqual([`${done} stop`]);
    terminals.close(failed);
    expect(terminals.state().terminals).toEqual([]);
    expect(fake.calls).toEqual([`${done} stop`, `${failed} stop`]);
  });

  test('after an engine server restart, each Terminal that still runs comes back with its name and attaches', async () => {
    const first = fakeLink();
    const before = await createTerminals({ db: store.db, link: first.link, folderOf, programFiles: 'C:\\Program Files' });
    const kept = before.start('s1', 'powershell', { cols: 80, rows: 20 });
    before.rename(kept, 'npm run dev');

    const second = fakeLink();
    second.running = [{ terminal: kept, session: 's1', code: null }];
    const after = await createTerminals({ db: store.db, link: second.link, folderOf, programFiles: 'C:\\Program Files' });
    second.events.get(kept)?.output('replayed');

    expect(second.attached).toEqual([kept]);
    expect(after.state().terminals).toEqual([{ id: kept, sessionId: 's1', shell: 'powershell', folder: 'C:\\work\\s1', name: 'npm run dev', code: null, asleep: false }]);
    expect(after.output(kept)).toBe('replayed');
  });

  test('after a Full restart, a Terminal with no process keeps its saved output under a "Harness restarted" line, and when its pane shows, a new shell starts in the same folder', async () => {
    const before = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files' });
    const id = before.start('s2', 'cmd', { cols: 80, rows: 20 });
    const outputDir = path.join(tmp, 'terminal-output');
    fs.mkdirSync(path.join(outputDir, 's2'), { recursive: true });
    fs.writeFileSync(path.join(outputDir, 's2', `${id}.txt`), 'C:\\work\\s2>npm run dev\r\nready\r\n');

    const fake = fakeLink();
    const after = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', outputDir });

    expect(after.state().terminals).toEqual([{ id, sessionId: 's2', shell: 'cmd', folder: 'C:\\work\\s2', name: 'Command Prompt', code: null, asleep: true }]);
    expect(after.output(id)).toMatch(/^C:\\work\\s2>npm run dev\r\nready\r\n\r\n.*Harness restarted.*\r\n$/);
    expect(fake.spawned).toEqual([]);

    after.wake(id, { cols: 90, rows: 25 });
    after.wake(id, { cols: 90, rows: 25 });

    expect(fake.spawned).toEqual([{ terminal: id, session: 's2', command: 'C:\\Windows\\System32\\cmd.exe', args: [], cwd: 'C:\\work\\s2', cols: 90, rows: 25, kept: after.output(id) }]);
    expect(after.state().terminals[0]?.asleep).toBe(false);
  });

  test('a shell Terminal that runs no command ends after 15 minutes with no Tab that shows its Session, keeps its output, and wakes again; a busy Terminal never ends by itself', async () => {
    let now = 0;
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', now: () => now });
    const idle = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    const busy = terminals.start('s2', 'powershell', { cols: 80, rows: 20 });
    const shown = terminals.start('s3', 'powershell', { cols: 80, rows: 20 });
    fake.events.get(idle)?.output('idle output');
    fake.running = [
      { terminal: idle, session: 's1', code: null },
      { terminal: busy, session: 's2', code: null, busy: true },
      { terminal: shown, session: 's3', code: null },
    ];

    await terminals.sweep(new Set(['s3']));
    now = 14 * 60_000;
    await terminals.sweep(new Set(['s3']));
    expect(fake.calls).toEqual([]);
    now = 15 * 60_000;
    await terminals.sweep(new Set(['s3']));
    fake.events.get(idle)?.exit(1);

    expect(fake.calls).toEqual([`${idle} sleep`]);
    expect(terminals.state().terminals.map((terminal) => [terminal.id, terminal.asleep, terminal.code])).toEqual([
      [idle, true, null],
      [busy, false, null],
      [shown, false, null],
    ]);
    expect(terminals.output(idle)).toBe('idle output');
    expect(await terminals.commands()).toEqual([{ id: busy, sessionId: 's2', name: 'Windows PowerShell' }]);
    terminals.wake(idle, { cols: 80, rows: 20 });
    expect(fake.spawned.at(-1)).toMatchObject({ terminal: idle, kept: `idle output${'\r\n'.repeat(20)}` });
  });

  test('when the Session host cannot tell which Terminals run a command, the idle sweep ends no Terminal', async () => {
    let now = 0;
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', now: () => now });
    const id = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    fake.link.list = async () => [{ terminal: id, session: 's1', pid: 1, busy: false, busyUnknown: true, code: null }];

    await terminals.sweep(new Set());
    now = 60 * 60_000;
    await terminals.sweep(new Set());

    expect(fake.calls).toEqual([]);
    expect(terminals.state().terminals[0]?.asleep).toBe(false);
  });

  test('a Terminal pauses while any window holds it back and resumes when the last window lets go or leaves', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const id = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    const first = {};
    const second = {};

    terminals.flow(id, first, true);
    terminals.flow(id, second, true);
    terminals.flow(id, first, true);
    terminals.flow(id, first, false);
    expect(fake.calls).toEqual([`${id} pause`]);
    terminals.flow(id, second, false);
    terminals.flow(id, second, false);

    expect(fake.calls).toEqual([`${id} pause`, `${id} resume`]);
  });

  test('a Terminal of a New Session page starts in the picked folder and joins the Session at the first Prompt; a closed page ends its Terminals', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const joins = terminals.start('tab:t1', 'powershell', { cols: 80, rows: 20 }, 'C:\\picked');
    terminals.setOpen('tab:t1', true);
    const ends = terminals.start('tab:t2', 'powershell', { cols: 80, rows: 20 }, 'C:\\other');

    terminals.adopt('tab:t1', 's9');
    terminals.endOwner('tab:t2');
    const later = terminals.start('s9', 'powershell', { cols: 80, rows: 20 });

    expect(fake.spawned.map((request) => request.cwd)).toEqual(['C:\\picked', 'C:\\other', 'C:\\work\\s9']);
    expect(terminals.state().terminals.map((terminal) => [terminal.id, terminal.sessionId, terminal.folder])).toEqual([
      [joins, 's9', 'C:\\picked'],
      [later, 's9', 'C:\\work\\s9'],
    ]);
    expect(terminals.state().open).toEqual(['s9']);
    expect(fake.calls).toEqual([`${joins} owner s9`, `${ends} stop`]);
  });

  test('a sleeping Terminal of a New Session page moves its saved output to the Session at the first Prompt, and a close of a sleeping Terminal deletes it', async () => {
    let now = 0;
    const outputDir = path.join(tmp, 'terminal-output');
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', outputDir, now: () => now });
    const id = terminals.start('tab:t1', 'powershell', { cols: 80, rows: 20 }, 'C:\\picked');
    fake.running = [{ terminal: id, session: 'tab:t1', code: null }];
    await terminals.sweep(new Set());
    now = 16 * 60_000;
    await terminals.sweep(new Set());
    expect(fake.calls).toEqual([`${id} sleep`]);
    fs.mkdirSync(path.join(outputDir, 'new-t1'), { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'new-t1', `${id}.txt`), 'saved');
    terminals.adopt('tab:t1', 's9');
    expect(fs.readFileSync(path.join(outputDir, 's9', `${id}.txt`), 'utf8')).toBe('saved');
    expect(fs.existsSync(path.join(outputDir, 'new-t1', `${id}.txt`))).toBe(false);
    terminals.close(id);
    expect(fs.existsSync(path.join(outputDir, 's9', `${id}.txt`))).toBe(false);
  });

  test('a saved output that cannot move keeps its place, and the Terminal rows still move to the Session', async () => {
    let now = 0;
    const outputDir = path.join(tmp, 'terminal-output');
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\Program Files', outputDir, now: () => now });
    const id = terminals.start('tab:t1', 'powershell', { cols: 80, rows: 20 }, 'C:\picked');
    fake.running = [{ terminal: id, session: 'tab:t1', code: null }];
    await terminals.sweep(new Set());
    now = 16 * 60_000;
    await terminals.sweep(new Set());
    fs.mkdirSync(path.join(outputDir, 'new-t1'), { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'new-t1', `${id}.txt`), 'saved');
    fs.mkdirSync(path.join(outputDir, 's9', `${id}.txt`, 'held'), { recursive: true });

    terminals.adopt('tab:t1', 's9');
    expect(fs.readFileSync(path.join(outputDir, 'new-t1', `${id}.txt`), 'utf8')).toBe('saved');
    const after = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\Program Files', outputDir, now: () => now });
    expect(after.state().terminals.map((terminal) => terminal.sessionId)).toEqual(['s9']);
  });

  test('after an app rewind moves the side store rows to a new Session ID, the Terminals join the new ID with their saved output, and the pane stays open', async () => {
    let now = 0;
    const outputDir = path.join(tmp, 'terminal-output');
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', outputDir, now: () => now });
    const running = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    const sleeping = terminals.start('s1', 'cmd', { cols: 80, rows: 20 });
    terminals.setOpen('s1', true);
    fake.running = [{ terminal: sleeping, session: 's1', code: null }];
    await terminals.sweep(new Set());
    now = 16 * 60_000;
    fake.running = [{ terminal: running, session: 's1', code: null, busy: true }, { terminal: sleeping, session: 's1', code: null }];
    await terminals.sweep(new Set());
    fs.mkdirSync(path.join(outputDir, 's1'), { recursive: true });
    fs.writeFileSync(path.join(outputDir, 's1', `${sleeping}.txt`), 'saved');
    moveSessionRows(store.db, [{ from: 's1', to: 's2' }]);

    terminals.adopt('s1', 's2');

    expect(terminals.state().terminals.map((terminal) => [terminal.id, terminal.sessionId])).toEqual([
      [running, 's2'],
      [sleeping, 's2'],
    ]);
    expect(terminals.state().open).toEqual(['s2']);
    expect(fake.calls).toEqual([`${sleeping} sleep`, `${running} owner s2`]);
    expect(fs.readFileSync(path.join(outputDir, 's2', `${sleeping}.txt`), 'utf8')).toBe('saved');
  });

  test('the side store keeps the open state of each Session and one height and fill state for all Sessions, and an open pane with no Terminal does not come back', async () => {
    const terminals = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files' });

    const kept = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    terminals.setOpen('s1', true);
    terminals.setOpen('s2', true);
    terminals.setOpen('s2', false);
    terminals.setOpen('s3', true);
    terminals.setLayout({ height: 240 });
    terminals.setLayout({ fill: true });

    const fake = fakeLink();
    fake.running = [{ terminal: kept, session: 's1', code: null }];
    const again = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    expect(again.state()).toMatchObject({ open: ['s1'], height: 240, fill: true });
  });

  test('when the last Terminal of a pane ends with code 0 or closes, the pane closes, so it never shows empty', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const first = terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    const second = terminals.start('s1', 'cmd', { cols: 80, rows: 20 });
    terminals.setOpen('s1', true);

    fake.events.get(first)?.exit(0);
    expect(terminals.state().open).toEqual(['s1']);
    terminals.close(second);
    expect(terminals.state().open).toEqual([]);

    const signIn = terminals.run('s1', { command: 'claude', args: ['auth', 'login'], name: 'Sign in', folder: 'C:\\work\\s1', env: {} }, { cols: 80, rows: 20 });
    terminals.setOpen('s1', true);
    fake.events.get(signIn)?.exit(0);
    expect(terminals.state()).toMatchObject({ terminals: [], open: [] });
    terminals.start('s1', 'powershell', { cols: 80, rows: 20 });
    expect(terminals.state().open).toEqual([]);
  });

  test('a CLI run starts its command in its own Terminal with its variables, reports its end, never sleeps, comes back after an engine server restart, and not after a Full restart', async () => {
    let now = 0;
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files', now: () => now });
    const ends: Array<[string, number | null]> = [];
    terminals.subscribe((event) => event.type === 'ended' && ends.push([event.id, event.code]));
    const cli = { command: 'C:\\engines\\2.1.316\\claude.exe', args: ['auth', 'login'], name: 'Sign in', folder: 'C:\\Users\\me', env: { DISABLE_AUTOUPDATER: '1' } };

    const signIn = terminals.run('settings', cli, { cols: 80, rows: 20 });
    const dialog = terminals.run('s1', { ...cli, args: ['--session-id', 'd1', '/plugin'], name: '/plugin', folder: 'C:\\work\\s1' }, { cols: 80, rows: 20 });
    fake.running = [{ terminal: dialog, session: 's1', code: null }];
    now = 20 * 60_000;
    await terminals.sweep(new Set());
    await terminals.sweep(new Set());

    expect(fake.spawned[0]).toEqual({ terminal: signIn, session: 'settings', command: cli.command, args: ['auth', 'login'], cwd: 'C:\\Users\\me', cols: 80, rows: 20, env: { DISABLE_AUTOUPDATER: '1' } });
    expect(terminals.state().terminals.map((terminal) => [terminal.name, terminal.shell, terminal.asleep])).toEqual([
      ['Sign in', 'cli', false],
      ['/plugin', 'cli', false],
    ]);
    fake.events.get(signIn)?.exit(0);
    expect(ends).toEqual([[signIn, 0]]);

    const second = fakeLink();
    second.running = [{ terminal: dialog, session: 's1', code: null }];
    const after = await createTerminals({ db: store.db, link: second.link, folderOf, programFiles: 'C:\\Program Files' });
    expect(second.attached).toEqual([dialog]);
    expect(after.state().terminals.map((terminal) => terminal.name)).toEqual(['/plugin']);
    const afterEnds: Array<[string, number | null]> = [];
    after.subscribe((event) => event.type === 'ended' && afterEnds.push([event.id, event.code]));
    after.close(dialog);
    expect(afterEnds).toEqual([[dialog, null]]);

    const restarted = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files' });
    terminals.run('s1', { ...cli, name: 'again' }, { cols: 80, rows: 20 });
    const full = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files' });
    expect(restarted.state().terminals).toEqual([]);
    expect(full.state().terminals).toEqual([]);
  });

  test('a Terminal takes a link, and moves to another owner with its live channel and its row', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const id = terminals.run('s1', { command: 'C:\\engines\\claude.exe', args: ['auth', 'login'], name: 'Sign in', folder: 'C:\\work\\s1', env: {} }, { cols: 80, rows: 20 });

    terminals.link(id, 'https://claude.example.test/oauth/authorize?state=s1');
    terminals.move(id, 'settings');

    expect(terminals.state().terminals).toMatchObject([{ id, sessionId: 'settings', link: 'https://claude.example.test/oauth/authorize?state=s1' }]);
    expect(fake.calls).toContain(`${id} owner settings`);
    expect(store.db.prepare('SELECT session_id FROM terminals WHERE id = ?').get(id)?.session_id).toBe('settings');
  });

  test('a persisted CLI run, the Terminal fallback, comes back asleep after a Full restart and runs its command again when its pane shows', async () => {
    const before = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files' });
    const cli = { command: 'C:\\engines\\claude.exe', args: ['--resume', 's1'], name: 'claude', folder: 'C:\\work\\s1', env: { DISABLE_AUTOUPDATER: '1' }, persist: true };
    const id = before.run('s1', cli, { cols: 80, rows: 20 });

    const fake = fakeLink();
    const after = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    expect(after.state().terminals.map((terminal) => [terminal.id, terminal.asleep])).toEqual([[id, true]]);
    after.wake(id, { cols: 90, rows: 25 });

    expect(fake.spawned).toEqual([{ terminal: id, session: 's1', command: cli.command, args: cli.args, cwd: cli.folder, cols: 90, rows: 25, env: cli.env, kept: after.output(id) }]);
  });

  test('a command line starts with the shell in the form that runs it after the profile and keeps the shell open', () => {
    const places = { programFiles: 'C:\\Program Files', systemRoot: 'C:\\Windows' };
    const line = `echo "it's" & worktree-01`;
    expect(shellCommand('powershell', places, line)).toEqual({ command: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', args: ['-NoLogo', '-NoExit', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')] });
    expect(shellCommand('cmd', places, line)).toEqual({ command: 'C:\\Windows\\System32\\cmd.exe', args: ['/s', '/k', line], commandLine: `/s /k "${line}"` });
    expect(shellCommand('git-bash', places, line)).toEqual({ command: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['--login', '-i', '-c', `${line}; exec bash --login -i`] });
    expect(shellCommand('cmd', places, '  ')).toEqual({ command: 'C:\\Windows\\System32\\cmd.exe', args: [] });
  });

  test('a Terminal with a command line spawns its shell with it, types nothing, and records the line until a Full restart; again starts a new shell with the line and the old output', async () => {
    const first = fakeLink();
    const before = await createTerminals({ db: store.db, link: first.link, folderOf, programFiles: 'C:\\Program Files', systemRoot: 'C:\\Windows' });
    const id = before.start('run:1', 'powershell', { cols: 80, rows: 24 }, 'C:\\work\\motor', ' worktree-01 ');
    expect(first.spawned[0]?.args.slice(0, 3)).toEqual(['-NoLogo', '-NoExit', '-EncodedCommand']);
    expect(before.state().terminals[0]).toMatchObject({ id, line: 'worktree-01' });
    first.events.get(id)?.output('PS C:\\work\\motor> ');
    expect(first.calls).toEqual([]);

    const second = fakeLink();
    second.running = [{ terminal: id, session: 'run:1', code: null }];
    expect((await createTerminals({ db: store.db, link: second.link, folderOf, programFiles: 'C:\\Program Files' })).state().terminals[0]?.line).toBe('worktree-01');

    const third = fakeLink();
    const restarted = await createTerminals({ db: store.db, link: third.link, folderOf, programFiles: 'C:\\Program Files', systemRoot: 'C:\\Windows' });
    expect(restarted.state().terminals[0]).toMatchObject({ id, asleep: true });
    expect(restarted.state().terminals[0]?.line).toBeUndefined();
    restarted.wake(id, { cols: 100, rows: 3 });
    expect(third.spawned[0]?.args).toEqual(['-NoLogo']);
    restarted.rename(id, 'worktree-01');
    const next = restarted.again(id, 'worktree-01', { cols: 100, rows: 3 });
    const view = restarted.state().terminals;
    expect(view.map((terminal) => [terminal.id, terminal.sessionId, terminal.folder, terminal.name, terminal.line])).toEqual([[next, 'run:1', 'C:\\work\\motor', 'worktree-01', 'worktree-01']]);
    expect(third.calls).toEqual([`${id} stop`]);
    expect(third.spawned[1]).toMatchObject({ terminal: next, cwd: 'C:\\work\\motor', args: ['-NoLogo', '-NoExit', '-EncodedCommand', Buffer.from('worktree-01', 'utf16le').toString('base64')] });
    expect(restarted.output(next ?? '')).toMatch(/^\r\n.*Harness restarted.*(\r\n){7}$/s);
    expect(third.spawned[1]?.kept).toBe(restarted.output(next ?? ''));
  });

  test('a Terminal state tells when the Session host ends the programs that a Terminal starts', async () => {
    const terminals = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files', keepsWindows: Promise.resolve(false) });
    await Promise.resolve();
    expect(terminals.state().windowsEnd).toBe(true);
    const newer = await createTerminals({ db: store.db, link: fakeLink().link, folderOf, programFiles: 'C:\\Program Files', keepsWindows: Promise.resolve(true) });
    await Promise.resolve();
    expect(newer.state().windowsEnd).toBeUndefined();
  });

  test('an ended Terminal reports its owner', async () => {
    const fake = fakeLink();
    const terminals = await createTerminals({ db: store.db, link: fake.link, folderOf, programFiles: 'C:\\Program Files' });
    const ends: Array<[string | undefined, number | null]> = [];
    terminals.subscribe((event) => event.type === 'ended' && ends.push([event.sessionId, event.code]));
    const id = terminals.start('run:1', 'cmd', { cols: 80, rows: 24 }, 'C:\\work\\motor');
    fake.events.get(id)?.exit(0);
    expect(ends).toEqual([['run:1', 0]]);
  });
});

