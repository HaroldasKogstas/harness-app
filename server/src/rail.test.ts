import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { migrations } from './migrations.ts';
import { openRailState } from './rail.ts';
import { openSideStore, type SideStore } from './side-store.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rail-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a new side store has no old rail parts to move into the layout, so the default rail layout keeps its Pulse and Flow', () => {
  expect(openRailState(store.db).get().partsInLayout).toBe(true);
});

test('the side store keeps whether the rail shows and which Modules are collapsed', () => {
  const rail = openRailState(store.db);
  const seen: unknown[] = [];
  rail.subscribe((state) => seen.push(state));
  expect(rail.get()).toEqual({ hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info', 'lot-map.map', 'flame-chart.flame'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} });

  rail.set({ hidden: true });
  rail.set({ collapsed: ['session-rail.outputs'] });

  expect(openRailState(store.db).get()).toEqual({ hidden: true, collapsed: ['session-rail.outputs'], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info', 'lot-map.map', 'flame-chart.flame'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} });
  expect(seen).toEqual([
    { hidden: true, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info', 'lot-map.map', 'flame-chart.flame'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} },
    { hidden: true, collapsed: ['session-rail.outputs'], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info', 'lot-map.map', 'flame-chart.flame'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} },
  ]);
});

test('the side store keeps the widths of the rail and the Sidebar and whether the Sidebar shows, and a null width goes back to the default', () => {
  const rail = openRailState(store.db);
  rail.set({ width: 420, sidebarWidth: 360, sidebarHidden: true, overlayWidth: 330, heights: {} });
  expect(openRailState(store.db).get()).toEqual({ hidden: false, collapsed: [], width: 420, sidebarWidth: 360, sidebarHidden: true, statusHidden: false, pageHidden: true, parts: ['info', 'lot-map.map', 'flame-chart.flame'], partsInLayout: true, columns: [], overlayWidth: 330, heights: {} });

  rail.set({ width: null });
  expect(openRailState(store.db).get()).toMatchObject({ width: null, sidebarWidth: 360 });
});

test('the side store keeps the rail parts that show, also none, and an old chosen tab maps to its part alone', () => {
  const rail = openRailState(store.db);
  rail.set({ parts: ['info', 'lot-map.map'] });
  expect(openRailState(store.db).get().parts).toEqual(['info', 'lot-map.map']);
  rail.set({ hidden: true });
  rail.set({ parts: [] });
  expect(openRailState(store.db).get()).toMatchObject({ hidden: true, parts: [] });

  store.db.exec("UPDATE rail_state SET parts = NULL, tab = 'lot-map.map'");
  expect(openRailState(store.db).get().parts).toEqual(['lot-map.map']);
  store.db.exec('UPDATE rail_state SET tab = NULL');
  expect(openRailState(store.db).get().parts).toEqual(['info', 'lot-map.map', 'flame-chart.flame']);
});

test('a stored rail from before the Flame part gets the Flame on once, and a Flame that the user turns off stays off', () => {
  const rail = openRailState(store.db);
  rail.set({ parts: ['info'] });
  store.db.exec("UPDATE rail_state SET parts = '[\"info\",\"lot-map.map\"]', parts_seen = NULL");
  expect(openRailState(store.db).get().parts).toEqual(['info', 'lot-map.map', 'flame-chart.flame']);

  rail.set({ parts: ['info', 'lot-map.map'] });
  expect(openRailState(store.db).get().parts).toEqual(['info', 'lot-map.map']);
  rail.set({ hidden: true });
  expect(openRailState(store.db).get().parts).toEqual(['info', 'lot-map.map']);
});

test('the side store keeps the column widths of the rail, and a rail from before the columns gets the Map on once', () => {
  const rail = openRailState(store.db);
  rail.set({ columns: [1.5, null, 0.5] });
  expect(openRailState(store.db).get().columns).toEqual([1.5, null, 0.5]);

  store.db.exec("UPDATE rail_state SET columns = NULL, parts = '[\"info\"]'");
  expect(openRailState(store.db).get()).toMatchObject({ parts: ['info', 'lot-map.map'], columns: [] });
  rail.set({ parts: ['info'] });
  expect(openRailState(store.db).get()).toMatchObject({ parts: ['info'], columns: [] });
});

test('the side store keeps whether the bottom panel shows and whether the rail layout holds the parts, and an older build keeps them', () => {
  const rail = openRailState(store.db);
  rail.set({ statusHidden: true, partsInLayout: true });
  expect(openRailState(store.db).get()).toMatchObject({ statusHidden: true, partsInLayout: true });

  store.db.exec("UPDATE rail_state SET hidden = 1, parts = '[\"info\"]'");
  expect(openRailState(store.db).get()).toMatchObject({ hidden: true, statusHidden: true, partsInLayout: true });
});
