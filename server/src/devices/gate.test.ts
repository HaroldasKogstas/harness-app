import { expect, test } from 'vitest';
import { sharesFor, type DevicesView, type DeviceView } from '@harness/protocol/devices';
import { agentHitsFor, outgoing, refusal } from './gate.ts';

test('Admin mode never reaches another Device, also with each share on', () => {
  const remote = { view: () => ({}) as never, shares: () => sharesFor('pc', {}, null) };
  const sessions = { s1: { state: 'on' as const, since: 1 } };
  expect(outgoing({ type: 'admin-mode', sessions }, remote, () => true, () => true)).toBeNull();
  expect(outgoing({ type: 'snapshot', asks: {}, adminMode: sessions } as never, remote, () => true, () => true)).toHaveProperty('adminMode', {});
  const notice = { type: 'notice' as const, sessionId: 'tab:t1', text: 'Admin mode did not start.' };
  expect(outgoing(notice, remote, (tab) => tab !== 't1', () => true)).toBeNull();
  expect(outgoing(notice, remote, (tab) => tab === 't1', () => true)).toEqual(notice);
});

test('a remote window gets no result of Ask an agent on a PC that does not let the viewer see its Sessions', () => {
  const hit = (sessionId: string, device?: string) => ({ sessionId, uuid: null, name: sessionId, project: null, time: null, role: null, quote: sessionId, reason: sessionId, confidence: 'high', ...(device === undefined ? {} : { device }) });
  const run = { state: 'done', prompt: 'x', queries: [], results: [hit('here'), hit('shared', 'd1'), hit('secret', 'd2')], error: null, startedAt: 1 };
  expect(agentHitsFor(run, (device) => device === 'd1')).toEqual({ ...run, results: [hit('here'), hit('shared', 'd1')] });
  expect(agentHitsFor({ results: 'secret' }, () => true)).toMatchObject({ state: 'idle', results: [] });
});

test('a phone with the default shares gets a small view with only the PCs that let it see their Sessions, and nothing that helps to pair, to reach, or to change a Device', () => {
  const pc = (deviceId: string, name: string, more: Partial<DeviceView> = {}): DeviceView => ({ deviceId, name, icon: 'laptop', color: '#5b8def', kind: 'pc', origin: 'https://secret.demo-net.ts.net:47811', state: 'trusted', online: true, lastSeen: 5, version: '0.8.0', addedAt: 7, addedBy: 'secret-by', shares: sharesFor('pc', {}, null), custom: { git: false }, sessions: 9, trustsThis: true, ...more });
  const view: DevicesView = {
    self: { deviceId: 'd0', name: 'desk-pc', icon: 'desktop', color: '#5b8def', kind: 'pc', origin: 'https://secret.demo-net.ts.net:47811' },
    devices: [pc('d1', 'travel-laptop'), pc('d2', 'secret-pc'), pc('d3', 'secret-new', { state: 'pending' }), pc('d4', 'secret-phone', { kind: 'phone' })],
    link: { enabled: true, state: 'on', error: null, origin: 'https://secret.demo-net.ts.net:47811', note: 'secret note' },
    offer: { code: 'SECRET', kind: 'pc', expires: 1, phoneUrl: null },
    tailnet: { installed: true, running: true, https: true, self: { name: 'secret', host: 'secret' }, peers: [], problem: null },
  };
  const phone = { view: () => ({}) as never, shares: () => sharesFor('phone', {}, null) };
  const joins = [{ device: 'd1', project: 'C:\\work\\demo', joined: null }, { device: 'd2', project: 'C:\\work\\secret', joined: null }];
  const sees = (device: string) => device !== 'd2';
  const small = outgoing({ type: 'devices', ...view }, phone, () => true, sees);
  expect(small).toMatchObject({ type: 'devices', small: true, offer: null, self: { name: 'desk-pc' }, devices: [{ deviceId: 'd1', name: 'travel-laptop', icon: 'laptop', color: '#5b8def', online: true }] });
  expect(small).toHaveProperty('devices.length', 1);
  expect(JSON.stringify([small, outgoing({ type: 'project-joins', joins }, phone, () => true, sees), outgoing({ type: 'snapshot', asks: {}, projectJoins: joins } as never, phone, () => true, sees)])).not.toMatch(/secret/i);
  const manager = { view: () => ({}) as never, shares: () => sharesFor('phone', {}, { devices: true }) };
  expect(outgoing({ type: 'devices', ...view }, manager, () => true, sees)).toMatchObject({ offer: null, devices: [{}, {}, {}, {}] });
  expect(outgoing({ type: 'devices', ...view }, { ...phone, shares: () => sharesFor('phone', {}, { sessions: false }) }, () => true, sees)).toBeNull();
});

test('a refusal names the share with its label, and a thing that no share allows keeps its own text', () => {
  expect(refusal({ type: 'ext-watch', watch: 4, extension: 'git', data: 'repos' }, 'git', 'desk-pc')).toEqual([
    { type: 'remote-refused', kind: 'ext-watch', share: 'git', text: 'desk-pc does not share Git with this Device.' },
    { type: 'ext-data', watch: 4, error: 'desk-pc does not share Git with this Device.' },
  ]);
  expect(refusal({ type: 'ext-call', call: 7, extension: 'stats', action: 'read', input: null }, 'stats', 'desk-pc')[1]).toEqual({ type: 'ext-result', call: 7, error: 'desk-pc does not share Stats with this Device.' });
  expect(refusal({ type: 'open-remote', device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'window' }, 'window', 'desk-pc')[0]).toMatchObject({ share: 'sessions', text: 'desk-pc does not share Sessions with this Device.' });
  expect(refusal({ type: 'quit' } as never, 'never', 'desk-pc')[0]).toMatchObject({ share: 'never', text: 'This needs the Harness window on desk-pc.' });
  expect(refusal({ type: 'path-kind', id: 2, path: 'C:\\work\\demo' } as never, 'files', 'desk-pc', 'desk-pc shares only the files of its Projects.')[0]).toMatchObject({ text: 'desk-pc shares only the files of its Projects.', id: 2 });
});
