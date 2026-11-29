import { expect, test } from 'vitest';
import { parseSample, seriesOf } from './system.ts';

test('a sample line with missing sources parses, and a bad line gives null', () => {
  expect(parseSample('{"t":1,"interval":1000,"cpu":{"logical":4}}')).toEqual({ t: 1, interval: 1000, cpu: { logical: 4 } });
  expect(parseSample('{"t":1}')).toBeNull();
  expect(parseSample('{"t":1,')).toBeNull();
});

test('the series sum the hardware adapters, or all adapters when none is hardware, and take the busiest disk', () => {
  const sample = parseSample(
    JSON.stringify({
      t: 1,
      interval: 1000,
      networks: [
        { id: 'a', name: 'Ethernet', hardware: true, received: 100, sent: 10 },
        { id: 'b', name: 'VPN', hardware: false, received: 90, sent: 9 },
      ],
      disks: [
        { id: '0', active: 3, read: 5, write: 0, volumes: [] },
        { id: '1', active: 40, read: 1, volumes: [] },
      ],
    }),
  );
  expect(sample).not.toBeNull();
  if (sample === null) return;
  expect(seriesOf(sample)).toMatchObject({ 'net.received': 100, 'net.sent': 10, 'net.b.received': 90, disk: 40, 'disk.read': 6, 'disk.write': 0 });
  expect(seriesOf({ ...sample, networks: sample.networks?.map((network) => ({ ...network, hardware: false })) })).toMatchObject({ 'net.received': 190, 'net.sent': 19 });
});
