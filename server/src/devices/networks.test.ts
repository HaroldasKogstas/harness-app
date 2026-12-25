import { expect, test, vi } from 'vitest';
import { homeOf, type MappedDrive, type PcNetwork } from '@harness/protocol/network-paths';
import type { NetworkPeer } from './network-files.ts';
import { drivesOf, openNetworks } from './networks.ts';

test('the list of Windows gives each drive letter with its network path, and nothing else', () => {
  const output = ['', 'HKEY_CURRENT_USER\\Network\\q', '    RemotePath    REG_SZ    \\\\desk-pc\\D', '', 'HKEY_CURRENT_USER\\Network\\R', '    RemotePath    REG_SZ    \\\\desk-pc\\My files\\code', '', 'HKEY_CURRENT_USER\\Network\\Printer', '    RemotePath    REG_SZ    \\\\desk-pc\\laser', '', 'End of search: 3 match(es) found.', ''].join('\r\n');
  expect(drivesOf(output)).toEqual([{ letter: 'Q', target: '\\\\desk-pc\\D' }, { letter: 'R', target: '\\\\desk-pc\\My files\\code' }]);
  expect(drivesOf('')).toEqual([]);
});

test('the drives of this PC and the shared folders of the paired PCs give the home of a folder, and each change is told one time', async () => {
  const network: PcNetwork = { computer: 'desk-pc', folders: [{ name: 'D', path: 'D:\\' }] };
  const desk: NetworkPeer = { device: 'desk', name: 'desk-pc', network, origin: 'https://desk-pc.demo-net.ts.net', online: true };
  let peers: NetworkPeer[] = [];
  let peersChanged = (): void => {};
  let clock = 0;
  const read = vi.fn<() => Promise<MappedDrive[]>>(async () => [{ letter: 'Q', target: '\\\\desk-pc\\D' }]);
  const networks = openNetworks({ shares: { own: () => null, subscribe: () => () => {} }, read, peers: () => peers, onPeers: (listener) => ((peersChanged = listener), () => {}), now: () => clock });
  const told = vi.fn();
  networks.subscribe(told);
  await networks.refresh();
  await networks.refresh();
  expect([read.mock.calls.length, told.mock.calls.length, homeOf('Q:\\code', networks.all()).device]).toEqual([1, 1, null]);
  peers = [{ ...desk, origin: 'https://other-pc.demo-net.ts.net' }];
  peersChanged();
  expect([told.mock.calls.length, homeOf('Q:\\code', networks.all()).device]).toEqual([1, null]);
  peers = [desk];
  peersChanged();
  peersChanged();
  expect([told.mock.calls.length, homeOf('Q:\\code', networks.all())]).toEqual([2, { device: 'desk', path: 'D:\\code' }]);
  clock += 60_000;
  await networks.refresh();
  expect([read.mock.calls.length, told.mock.calls.length]).toEqual([2, 2]);
});

test('the tailnet address of a paired PC counts as its name, one status of the tailnet is enough, and the address of a PC that is not paired never counts', async () => {
  const network: PcNetwork = { computer: 'desk-pc', folders: [{ name: 'D', path: 'D:\\' }] };
  const desk: NetworkPeer = { device: 'desk', name: 'desk-pc', network, origin: 'https://Desk-PC.demo-net.ts.net:47811', online: true };
  let peers: NetworkPeer[] = [];
  let peersChanged = (): void => {};
  let clock = 0;
  const tailnet = vi.fn(async () => [{ host: 'desk-pc.demo-net.ts.net', addresses: ['100.64.0.1', 'fd7a:115c:a1e0::1'] }, { host: 'old-pc.demo-net.ts.net', addresses: ['100.64.0.9'] }]);
  const drives = [{ letter: 'Q', target: '\\\\100.64.0.1\\D' }, { letter: 'R', target: '\\\\100.64.0.9\\D' }, { letter: 'S', target: '\\\\desk-pc.demo-net.ts.net\\D' }];
  const networks = openNetworks({ shares: { own: () => null, subscribe: () => () => {} }, read: async () => drives, peers: () => peers, onPeers: (listener) => ((peersChanged = listener), () => {}), tailnet, now: () => clock });
  await networks.refresh();
  expect(tailnet).not.toHaveBeenCalled();
  peers = [desk];
  peersChanged();
  await vi.waitFor(() => expect(homeOf('Q:\\code', networks.all())).toEqual({ device: 'desk', path: 'D:\\code' }));
  expect(['R:\\code', 'S:\\code', '\\\\100.64.0.1\\D\\code'].map((folder) => homeOf(folder, networks.all()).device)).toEqual([null, 'desk', 'desk']);
  clock += 60_000;
  await networks.refresh();
  expect(tailnet).toHaveBeenCalledTimes(1);
});
