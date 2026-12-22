import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { activate, createNotifications, type NotificationOptions } from './notifications.ts';

let tmp: string | undefined;

afterEach(() => {
  if (tmp !== undefined) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

function fakes() {
  const log: string[] = [];
  const clicks = new Map<string, () => void>();
  let made = 0;
  const make = (options: NotificationOptions) => {
    const name = `${options.id}#${++made}`;
    log.push(`new ${name} ${options.title} | ${options.body} silent=${options.silent} group=${options.groupId}`);
    return { show: () => log.push(`show ${name}`), close: () => log.push(`close ${name}`), on: (_event: 'click', listener: () => void) => clicks.set(name, listener) };
  };
  return { log, clicks, make };
}

test('one silent Windows notification for each Session: a new one replaces the old one by its id, close removes it, and a click shows the Session', () => {
  const { log, clicks, make } = fakes();
  const clicked: string[] = [];
  const notes = createNotifications({ make, onClick: (id) => clicked.push(id), devFile: null });

  notes.show({ id: 's1', title: 'Fix the parser · motor', body: 'Done.' });
  notes.show({ id: 's1', title: 'Fix the parser · motor', body: 'Bash: npm test' });
  notes.show({ id: 's2', title: 'Other', body: 'Which file?' });
  notes.close('s2');
  clicks.get('s1#2')?.();
  notes.close('s1');

  expect(log).toEqual([
    'new s1#1 Fix the parser · motor | Done. silent=true group=harness',
    'show s1#1',
    'close s1#1',
    'new s1#2 Fix the parser · motor | Bash: npm test silent=true group=harness',
    'show s1#2',
    'new s2#3 Other | Which file? silent=true group=harness',
    'show s2#3',
    'close s2#3',
  ]);
  expect(clicked).toEqual(['s1']);
});

test('a notification of a Session on another PC gets a short id, because Windows takes at most 64 characters, and its click still names the Device and the Session', () => {
  const { log, clicks, make } = fakes();
  const made: NotificationOptions[] = [];
  const clicked: string[] = [];
  const notes = createNotifications({ make: (options) => (made.push(options), make(options)), onClick: (id) => clicked.push(id), devFile: null });
  const session = '0a1b2c3d-0000-4000-8000-00000000d35c:0a1b2c3d-0000-4000-8000-00000000f0f1';
  const other = '0a1b2c3d-0000-4000-8000-00000000d35c:0a1b2c3d-0000-4000-8000-00000000f0f2';

  notes.show({ id: session, title: 'Fix the parser · motor', body: 'Done.' });
  notes.show({ id: other, title: 'Other', body: 'Done.' });
  const [first = '', second = ''] = made.map((options) => options.id);
  expect([first.length <= 64, second.length <= 64, first !== second]).toEqual([true, true, true]);
  expect(made[0]?.toastXml).toContain(`launch="${session}"`);
  clicks.get(`${first}#1`)?.();
  notes.close(other);
  expect(clicked).toEqual([session]);
  expect(log.at(-1)).toBe(`close ${second}#2`);
});

test('with the dev-only notification file, a test writes each show and close there and makes no real notification', () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-notify-'));
  const devFile = path.join(tmp, 'dev-notifications.txt');
  const { log, make } = fakes();
  const notes = createNotifications({ make, onClick: () => {}, devFile });
  notes.show({ id: 's1', title: 'A', body: 'B' });
  notes.close('s1');
  expect(log).toEqual([]);
  expect(fs.readFileSync(devFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
    { action: 'show', id: 's1', title: 'A', body: 'B' },
    { action: 'close', id: 's1' },
  ]);
});

test('the toast of a notification has the Session ID as its launch text, escaped, and silent audio', () => {
  const { make } = fakes();
  const made: NotificationOptions[] = [];
  const notes = createNotifications({ make: (options) => (made.push(options), make(options)), onClick: () => {}, devFile: null });
  notes.show({ id: 'a&"<b', title: 'Fix <it>', body: "It's & done" });

  expect(made[0]?.toastXml).toBe(
    '<toast launch="a&amp;&quot;&lt;b"><visual><binding template="ToastGeneric"><text>Fix &lt;it&gt;</text><text>It&apos;s &amp; done</text></binding></visual><audio silent="true"/></toast>',
  );
});

test('an activation with a launch text opens that Session, and one with an empty text shows the window', () => {
  const calls: string[] = [];
  const open = (id: string): number => calls.push(`open ${id}`);
  const show = (): number => calls.push('show');
  activate({ arguments: 's1' }, open, show);
  activate({ arguments: '' }, open, show);

  expect(calls).toEqual(['open s1', 'show']);
});
