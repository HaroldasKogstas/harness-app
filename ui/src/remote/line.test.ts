import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createLine, restMs } from './line.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function run({ rests = true } = {}) {
  const pc = { status: 200 as number | null, visible: true, online: true, busy: false, answers: true };
  const log: string[] = [];
  const views: string[] = [];
  const line = createLine({
    dial() {
      log.push('dial');
      line.dialed({
        ping: () => void (pc.answers && setTimeout(() => (line.heard(), line.answered()), 50)),
        unsent: () => 0,
        drop: () => log.push('drop'),
      });
    },
    look: () => new Promise((resolve) => setTimeout(() => resolve(pc.status), 100)),
    ended: () => log.push('ended'),
    show: (view) => views.push(view),
    visible: () => pc.visible,
    online: () => pc.online,
    busy: () => pc.busy,
    rests,
  });
  const open = (): void => {
    line.opened();
    line.heard();
    line.ready();
  };
  const taken = (): string[] => log.splice(0);
  const see = (visible: boolean): void => {
    pc.visible = visible;
    line.seen();
  };
  const start = (): void => {
    line.dialed({ ping: () => {}, unsent: () => 0, drop: () => log.push('drop') });
    line.closed(1006);
    line.network();
    open();
    taken();
    views.length = 0;
  };
  start();
  return { pc, line, open, taken, views, see, wait: (ms: number) => vi.advanceTimersByTimeAsync(ms) };
}

test('a socket that hangs is given up after 4 s, and a small request that gets an answer brings the next socket at once', async () => {
  const { pc, line, taken, wait, open, views } = run();
  pc.status = null;
  line.closed(1006);
  await wait(1000);
  expect(taken()).toEqual(['dial']);
  await wait(3990);
  expect(taken()).toEqual([]);
  await wait(20);
  expect(taken()).toEqual(['drop', 'dial']);
  await wait(3000);
  expect([taken(), views]).toEqual([[], ['lost']]);
  pc.status = 200;
  await wait(1300);
  expect(taken()).toEqual(['drop', 'dial']);
  await wait(3000);
  expect(taken()).toEqual([]);
  open();
  expect(views).toEqual(['lost', 'up']);
});

test('a socket that dies with no word: the words come one time and stay until fresh data is there, and a network that works again brings the next socket within 3 s', async () => {
  const { pc, taken, wait, open, views } = run();
  pc.answers = false;
  await wait(6900);
  expect([taken(), views]).toEqual([['drop', 'dial'], []]);
  open();
  pc.status = null;
  await wait(40_000);
  expect(views).toEqual(['lost']);
  pc.status = 200;
  taken();
  await wait(3000);
  expect(taken()).toEqual(['drop', 'dial']);
  open();
  expect(views).toEqual(['lost', 'up']);
});

test('while the PC refuses, few sockets and many small requests go out, and a refused login ends the window', async () => {
  const { pc, line, taken, wait } = run();
  pc.status = 502;
  const refuse = async (seconds: number): Promise<number> => {
    let dials = 0;
    for (let i = 0; i < seconds * 2; i += 1) {
      await wait(500);
      if (!taken().includes('dial')) continue;
      dials += 1;
      line.closed(1006);
    }
    return dials;
  };
  line.closed(1006);
  expect(await refuse(60)).toBeLessThan(14);
  pc.status = 401;
  await wait(3200);
  expect(taken().at(-1)).toBe('ended');
  await wait(60_000);
  expect(taken()).toEqual([]);
});

test('after a look at the phone a silent socket is given up within 2 s when the PC answers a small request, and an alive one stays', async () => {
  const { pc, taken, wait, see, views } = run();
  see(false);
  await wait(5000);
  see(true);
  await wait(4000);
  expect(taken()).toEqual([]);
  see(false);
  await wait(5000);
  pc.answers = false;
  see(true);
  await wait(1500);
  expect([taken(), views]).toEqual([['drop', 'dial'], []]);
});

test('in the background a phone closes its socket after 30 s and tries nothing until the screen shows again, but a Prompt on its way keeps it', async () => {
  const { pc, taken, wait, see, open, views, line } = run();
  pc.busy = true;
  see(false);
  await wait(restMs + 20_000);
  expect(taken()).toEqual([]);
  pc.busy = false;
  await wait(6000);
  expect(taken()).toEqual(['drop']);
  await wait(3_600_000);
  expect(taken()).toEqual([]);
  see(true);
  expect(taken()).toEqual(['dial']);
  await wait(500);
  open();
  expect(views).toEqual([]);
  see(false);
  line.closed(1006);
  await wait(60_000);
  expect(taken()).toEqual([]);
});

test('a process that Android froze takes a new socket at once', async () => {
  const { taken, see, pc } = run();
  see(false);
  vi.setSystemTime(Date.now() + 900_000);
  pc.answers = false;
  see(true);
  expect(taken()).toEqual(['drop', 'dial']);
});

test('the words tell the truth: offline within a second, no connection when a command gets no answer, and nothing while the first data of a slow line still comes', async () => {
  const { pc, line, taken, wait, open, views } = run();
  pc.answers = false;
  pc.status = null;
  pc.online = false;
  line.network();
  await wait(1000);
  expect(views).toEqual(['offline']);
  pc.online = true;
  line.network();
  await wait(1900);
  expect(views).toEqual(['offline']);
  await wait(200);
  expect(views.splice(1)).toEqual(['lost']);
  pc.answers = true;
  line.network();
  await wait(100);
  expect(views).toEqual(['offline', 'up']);
  pc.answers = false;
  line.asks();
  await wait(2400);
  expect(views.length).toBe(2);
  await wait(1100);
  expect(views.at(-1)).toBe('lost');
  await wait(2600);
  expect(taken()).toEqual(['drop', 'dial']);
  pc.status = 200;
  line.opened();
  await wait(15_000);
  expect([taken(), views.at(-1)]).toEqual([[], 'lost']);
  open();
  expect(views).toEqual(['offline', 'up', 'lost', 'up']);
});
