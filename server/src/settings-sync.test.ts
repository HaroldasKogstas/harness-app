import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { sharesFor, type Shares } from '@harness/protocol/devices';
import type { Settings } from '@harness/protocol/settings';
import { migrations } from './migrations.ts';
import { openSettingsSync, type SettingsSync } from './settings-sync.ts';
import { watchSettings, type SettingsWatcher } from './settings.ts';
import { openSideStore } from './side-store.ts';

let tmp: string;
let closers: Array<() => void>;
let clock: number;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-settings-sync-'));
  closers = [];
  clock = 1_000;
});

afterEach(() => {
  for (const close of closers.reverse()) close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const template = (name: string, text = name) => ({ name, text });

type Pc = { id: string; settings: SettingsWatcher; sync: SettingsSync; shares: Shares; file: string; writes: number; links: Set<Pc>; sent: string[] };

function pc(number: number, given: Record<string, unknown>, ahead = 0): Pc {
  const folder = path.join(tmp, `pc-${number}`);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'settings.json');
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(given));
  const store = openSideStore(folder, migrations);
  const settings = watchSettings(file);
  const id = `00000000-0000-4000-8000-00000000000${number}`;
  const sync = openSettingsSync({ db: store.db, settings, self: () => id, extensionSchema: () => undefined, log: () => {}, now: () => clock + ahead, settleMs: 0 });
  const made: Pc = { id, settings, sync, shares: {}, file, writes: 0, links: new Set(), sent: [] };
  settings.subscribe(() => made.writes++);
  sync.subscribe(({ ids, from }) => {
    for (const other of made.links) if (other.id !== from) send(made, other, ids);
  });
  closers.push(() => {
    sync.close();
    settings.close();
    store.close();
  });
  return made;
}

function send(from: Pc, to: Pc, ids: ReadonlySet<string> | null): void {
  const entries = from.sync.entries(ids);
  for (const entry of entries) from.sent.push(`${to.id.at(-1)} ${entry.id}`);
  to.sync.take(from.id, entries, sharesFor('pc', to.shares, null));
}

function join(a: Pc, b: Pc): void {
  a.links.add(b);
  b.links.add(a);
  send(a, b, null);
  send(b, a, null);
}

function part(a: Pc, b: Pc): void {
  a.links.delete(b);
  b.links.delete(a);
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

async function change(at: Pc, values: Partial<Settings>, ms = 1_000): Promise<void> {
  clock += ms;
  at.settings.change(values);
  await settled();
}

const names = (at: Pc): string[] => at.settings.current().promptTemplates.map((item) => item.name);

test('the first time changes nothing, then only a change that somebody makes travels, and the own templates of each PC stay', async () => {
  const desk = pc(1, { promptTemplates: [template('desk')], defaultModel: 'opus', tabDesign: 'edge' });
  const laptop = pc(2, { promptTemplates: [template('laptop')], defaultModel: 'sonnet', keepGoingMinutes: 30 });
  join(desk, laptop);
  await settled();
  expect([desk.writes, laptop.writes, desk.sent, laptop.sent]).toEqual([0, 0, [], []]);
  await change(desk, { promptTemplates: [template('desk'), template('review')], tabDesign: 'classic', riderPath: 'C:\\work\\demo\\rider64.exe' });
  expect(names(laptop)).toEqual(['laptop', 'review']);
  expect([laptop.settings.current().defaultModel, laptop.settings.current().tabDesign, laptop.settings.current().riderPath]).toEqual(['sonnet', 'top-row', null]);
  await change(laptop, { keepGoingMinutes: 45 });
  await change(laptop, { keepGoingMinutes: undefined });
  expect(desk.settings.picked()).not.toContain('keepGoingMinutes');
  await change(desk, { promptTemplates: [template('desk')] });
  expect(names(laptop)).toEqual(['laptop']);
});

test('the later change wins after two PCs were apart, also when the clock of one PC is ahead', async () => {
  const desk = pc(1, {}, 3_600_000);
  const laptop = pc(2, {});
  await change(laptop, { keepGoingMinutes: 15, defaultModel: 'sonnet' });
  await change(desk, { keepGoingMinutes: 20 });
  join(desk, laptop);
  expect([desk, laptop].map((at) => [at.settings.current().keepGoingMinutes, at.settings.current().defaultModel])).toEqual([[20, 'sonnet'], [20, 'sonnet']]);
  await change(laptop, { keepGoingMinutes: 5 });
  expect(desk.settings.current().keepGoingMinutes).toBe(5);
  part(desk, laptop);
  await change(desk, { keepGoingMinutes: 60 });
  await change(laptop, { keepGoingMinutes: 90 }, 3_600_001);
  join(desk, laptop);
  expect([desk, laptop].map((at) => at.settings.current().keepGoingMinutes)).toEqual([90, 90]);
});

test('the look of each Device is one item, so all PCs show the same icons, also after a PC was off', async () => {
  const [desk, laptop] = [pc(1, {}), pc(2, {})];
  const look = (name: string, icon: string) => ({ name, icon, color: null });
  await change(desk, { deviceLooks: { [desk.id]: look('desk-pc', 'tower'), [laptop.id]: look('travel-laptop', 'rocket') } });
  join(desk, laptop);
  expect(laptop.settings.current().deviceLooks).toEqual(desk.settings.current().deviceLooks);
  part(desk, laptop);
  await change(laptop, { deviceLooks: { ...laptop.settings.current().deviceLooks, [desk.id]: look('desk-pc', 'moon') } });
  await change(desk, { deviceLooks: { ...desk.settings.current().deviceLooks, [laptop.id]: look('travel-laptop', 'laptop') } });
  join(desk, laptop);
  for (const at of [desk, laptop]) expect(at.settings.current().deviceLooks).toEqual({ [desk.id]: look('desk-pc', 'moon'), [laptop.id]: look('travel-laptop', 'laptop') });
  laptop.shares = { devices: false };
  await change(desk, { deviceLooks: { ...desk.settings.current().deviceLooks, [laptop.id]: look('travel-laptop', 'star') } });
  expect(laptop.settings.current().deviceLooks[laptop.id]?.icon).toBe('laptop');
});

test('a change goes to a third PC one time and never comes back', async () => {
  const [desk, laptop, office] = [pc(1, {}), pc(2, {}), pc(3, {})] as [Pc, Pc, Pc];
  join(desk, laptop);
  join(laptop, office);
  await change(desk, { keepGoingMinutes: 20 });
  expect(office.settings.current().keepGoingMinutes).toBe(20);
  expect([desk.sent, laptop.sent, office.sent]).toEqual([['2 keepGoingMinutes'], ['3 keepGoingMinutes'], []]);
  join(desk, office);
  const before = [desk, laptop, office].map((at) => at.writes);
  await change(desk, { keepGoingMinutes: 45 });
  expect([desk, laptop, office].map((at) => at.settings.current().keepGoingMinutes)).toEqual([45, 45, 45]);
  expect([desk, laptop, office].map((at) => at.writes)).toEqual(before.map((count) => count + 1));
});

test('a group that is off neither sends nor takes, and a share that is off takes nothing', async () => {
  const desk = pc(1, {});
  const laptop = pc(2, {});
  join(desk, laptop);
  laptop.shares = { control: false };
  await change(desk, { keepGoingMinutes: 20, promptTemplates: [template('review')] });
  expect([laptop.settings.current().keepGoingMinutes, names(laptop)]).toEqual([20, ['micro-manage']]);
  laptop.shares = { settings: false };
  await change(desk, { keepGoingMinutes: 30 });
  expect(laptop.settings.current().keepGoingMinutes).toBe(20);
  laptop.shares = {};
  laptop.settings.change({ devices: { ...laptop.settings.current().devices, sync: { helpers: false } } });
  send(desk, laptop, null);
  expect([laptop.settings.current().keepGoingMinutes, names(laptop)]).toEqual([20, ['review']]);
  await change(laptop, { keepWarmHours: 5 });
  expect(desk.settings.current().keepWarmHours).toBe(10);
  laptop.settings.change({ devices: { ...laptop.settings.current().devices, sync: {} } });
  send(desk, laptop, null);
  expect([laptop.settings.current().keepGoingMinutes, desk.settings.current().keepWarmHours]).toEqual([30, 5]);
});

test('a settings file that is lost, a copy of the settings, and a value that this version refuses take nothing from the other PC', async () => {
  const desk = pc(1, { promptTemplates: [template('desk')], keepGoingMinutes: 20 });
  const laptop = pc(2, { promptTemplates: [template('laptop')] });
  join(desk, laptop);
  await change(desk, { promptTemplates: [template('desk'), template('review')], keepGoingMinutes: 25 });
  desk.settings.change({ promptTemplates: [template('copied')] }, 'copy');
  fs.rmSync(desk.file);
  await expect.poll(() => desk.settings.picked(), { timeout: 5_000 }).toEqual([]);
  await settled();
  expect([names(laptop), laptop.settings.current().keepGoingMinutes]).toEqual([['laptop', 'review'], 25]);
  fs.writeFileSync(desk.file, JSON.stringify({ promptTemplates: 'broken', keepGoingMinutes: 25, defaultModel: 'opus' }));
  await expect.poll(() => desk.settings.current().defaultModel, { timeout: 5_000 }).toBe('opus');
  await change(desk, { keepGoingMinutes: 35 });
  expect([names(laptop), laptop.settings.current().keepGoingMinutes]).toEqual([['laptop', 'review'], 35]);
  await change(laptop, { promptTemplates: [] });
  expect(JSON.parse(fs.readFileSync(desk.file, 'utf8'))).toMatchObject({ promptTemplates: 'broken' });
});

test('a change is kept through a stop of the engine server, and a name that somebody types leaves no parts', async () => {
  const desk = pc(1, {});
  const laptop = pc(2, {});
  for (const name of ['re', 'revi', 'review']) desk.settings.change({ promptTemplates: [template(name)] });
  desk.settings.change({ keepGoingMinutes: 20 });
  closers.shift()?.();
  const again = pc(1, {});
  expect(again.sync.entries(null).map((entry) => entry.id).sort()).toEqual(['keepGoingMinutes', 'promptTemplates/micro-manage', 'promptTemplates/review']);
  join(again, laptop);
  expect([names(laptop), laptop.settings.current().keepGoingMinutes]).toEqual([['review'], 20]);
});
