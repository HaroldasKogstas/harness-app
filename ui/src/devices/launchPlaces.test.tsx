import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { emptyNewSession } from '@harness/protocol/launch';
import { peerProjectKey, type ProjectHome } from '@harness/protocol/project-join';
import { LaunchOptions } from '../LaunchOptions.tsx';
import { DeviceFilter, launchLists, nextDevicesOff, type PlaceSection } from './launchPlaces.tsx';
import type { PeerPlace, RowDevice, SidebarDevices } from './sidebar.ts';

afterEach(cleanup);

const desk: RowDevice = { id: 'desk', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', online: true, self: true };
const laptop: RowDevice = { ...desk, id: 'laptop', name: 'travel-laptop', icon: 'laptop', self: false };
const server: RowDevice = { ...laptop, id: 'server', name: 'old-server', online: false };
const closed: RowDevice = { ...laptop, id: 'closed', name: 'work-pc', controls: false };
const place = (device: RowDevice, path: string, newest: number, gone = false): PeerPlace => ({ device, path, name: path.split('\\').at(-1) ?? path, newest, gone });

const places: Record<string, PeerPlace[]> = {
  'C:\\work\\game': [place(laptop, 'D:\\code\\game', 90)],
  'D:\\code\\notes': [place(laptop, 'D:\\code\\notes', 70)],
  'E:\\demo-one': [place(server, 'E:\\demo-one', 60)],
  'E:\\demo-two': [place(closed, 'E:\\demo-two', 50)],
  'E:\\old': [place(laptop, 'E:\\old', 99, true)],
};
const devices: SidebarDevices = { self: desk, others: [laptop, server, closed], of: () => null, placeOf: () => null, places: (project) => places[project] ?? [], away: () => false };
const homes = new Map(Object.entries(places).map(([path, [first]]): [string, ProjectHome] => [peerProjectKey(first?.device.id ?? '', first?.path ?? ''), { path, name: path.split('\\').at(-1) ?? path, own: path.startsWith('C:') }]));
const projects = [
  { path: 'C:\\work\\site', name: 'site' },
  { path: 'C:\\work\\game', name: 'game' },
];
const own = [
  { ...projects[0], newest: 80 },
  { ...projects[1], newest: 10 },
] as Array<{ path: string; name: string; newest: number }>;

test('the Folder list has one row for each Project of all PCs, the last used first, and says why a PC cannot take a Session', () => {
  const lists = launchLists(projects, own, homes, devices);
  const rows = lists?.rows ?? [];
  expect(lists?.devices.map((device) => device.name)).toEqual(['desk-pc', 'travel-laptop', 'old-server', 'work-pc']);
  expect(rows.map((row) => [row.name, row.devices.map((device) => device.name).join('+'), row.off ?? ''])).toEqual([
    ['game', 'desk-pc+travel-laptop', ''],
    ['site', 'desk-pc', ''],
    ['notes', 'travel-laptop', ''],
    ['demo-one', 'old-server', 'offline'],
    ['demo-two', 'work-pc', 'not shared'],
  ]);
  expect(rows[0]?.title).toBe('C:\\work\\game on desk-pc\nD:\\code\\game on travel-laptop');
  expect(launchLists(projects, own, new Map(), { ...devices, others: [] })).toBeUndefined();
  expect(launchLists(projects, own, new Map(), undefined)).toBeUndefined();
});

test('the Device icons filter the Folder list, say where a joined Project starts, and never leave the list empty', () => {
  const named = (off: string[]): string[] => (launchLists(projects, own, homes, devices, off)?.rows ?? []).map((row) => `${row.name} ${row.devices.map((device) => device.name).join('+')}${row.away === undefined ? '' : ` at ${row.away.path}`}`);
  expect(named(['self', 'server', 'closed'])).toEqual(['game travel-laptop at D:\\code\\game', 'notes travel-laptop at D:\\code\\notes']);
  expect(named(['laptop', 'server', 'closed'])).toEqual(['site desk-pc', 'game desk-pc']);
  expect(named(['self', 'laptop', 'server', 'closed'])).toHaveLength(5);
  const all = [desk, laptop, server];
  expect(nextDevicesOff(all, [], laptop, false)).toEqual(['laptop']);
  expect(nextDevicesOff(all, ['laptop'], laptop, false)).toEqual([]);
  expect(nextDevicesOff(all, ['laptop', 'server'], desk, false)).toEqual([]);
  expect(nextDevicesOff(all, ['server'], laptop, true)).toEqual(['self', 'server']);
  expect(nextDevicesOff(all, ['gone', 'laptop'], server, false)).toEqual(['gone', 'laptop', 'server']);
});

test('the icon of a Device that is off is gray, never the color of another Device', () => {
  const green = { ...laptop, color: '#4caf7d' };
  render(<DeviceFilter lists={{ rows: [], devices: [desk, green], on: new Set([desk.id]) }} onToggle={() => {}} />);
  const icon = (name: string): string => (screen.getByRole('button', { name }).firstElementChild as HTMLElement).style.color;
  expect(icon('travel-laptop')).toBe('var(--faint)');
  cleanup();
  render(<DeviceFilter lists={{ rows: [], devices: [desk, green], on: new Set([desk.id, green.id]) }} onToggle={() => {}} />);
  expect(icon('travel-laptop')).toBe('rgb(76, 175, 125)');
});

test('the Worktree list has a section for each PC, and a pick on another PC names its folder and its worktree', () => {
  const section: PlaceSection = {
    device: laptop,
    folder: 'D:\\code\\game',
    name: null,
    off: null,
    reading: false,
    git: true,
    rows: [
      { path: 'D:\\code\\game', name: 'game', branch: 'develop', commit: null, main: true, off: null },
      { path: 'D:\\code\\game-map', name: 'game-map', branch: 'feature/map', commit: null, main: false, off: null },
    ],
  };
  const onPick = vi.fn();
  const onChange = vi.fn();
  const list = (sections: PlaceSection[]) => (
    <LaunchOptions
      state={{ ...emptyNewSession, folder: 'C:\\work\\game' }}
      defaults={{ model: null, effort: null, permissionMode: null }}
      projects={projects}
      git={true}
      worktrees={[{ path: 'C:\\work\\game', name: 'game', branch: 'main', commit: null, main: true, off: null }]}
      onChange={onChange}
      away={{ self: desk, sections, onPick }}
    />
  );
  const view = render(list([section]));
  const pick = (index: number): void => {
    fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
    fireEvent.click(screen.getAllByRole('option')[index] as HTMLElement);
  };
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  expect(screen.getAllByTestId('option-heading').map((heading) => heading.textContent)).toEqual(['desk-pcthis PC', 'travel-laptop']);
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Main foldermain', 'New worktree and branchclaude/…', 'Main folderdevelop', 'game-mapfeature/map', 'New worktree and branchclaude/…']);
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  pick(2);
  pick(3);
  pick(4);
  expect(onPick.mock.calls.map(([call]) => call)).toEqual([
    { device: 'laptop', folder: 'D:\\code\\game' },
    { device: 'laptop', folder: 'D:\\code\\game', place: 'D:\\code\\game-map' },
    { device: 'laptop', folder: 'D:\\code\\game', fresh: true },
  ]);
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(list([{ ...section, off: 'offline', git: false, rows: [] }]));
  pick(2);
  expect(onPick).toHaveBeenCalledTimes(3);
  expect(screen.getAllByTestId('option-heading').at(-1)?.textContent).toBe('travel-laptopoffline');
  view.rerender(list([]));
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Worktree' }));
  expect(screen.queryAllByTestId('option-heading')).toEqual([]);
});
