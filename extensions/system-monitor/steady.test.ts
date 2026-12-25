import { expect, test } from 'vitest';
import type { SystemSample } from '@harness/extension-api';
import { createSteady } from './steady.ts';

test('the CPU keeps its list of the busiest processes when a sample has none yet, such as the first one after a start of the engine server', () => {
  const steady = createSteady();
  const sample = (t: number, cpu: Record<string, unknown>): SystemSample => ({ t, interval: 1000, cpu: { use: 5, logical: 8, ...cpu } }) as SystemSample;
  const top = [{ name: 'demo.exe', count: 1, value: 4 }];

  expect(steady(sample(1000, {})).cpu?.top).toBeUndefined();
  steady(sample(2000, { top }));
  expect(steady(sample(3000, {})).cpu?.top).toEqual(top);
  expect(steady(sample(13_000, {})).cpu?.top).toBeUndefined();
});

test('a GPU keeps its engine rows and its facts when a sample leaves them out, so the Module keeps its height, and it forgets a fact after 10 s', () => {
  const steady = createSteady();
  const sample = (t: number, gpu: Record<string, unknown>): SystemSample => ({ t, interval: 1000, gpus: [{ id: 'g1', name: 'Made-up GPU', ...gpu }] }) as SystemSample;
  steady(sample(1000, { use: 20, temp: 50, engines: [{ name: '3D', use: 20 }, { name: 'Compute_0', use: 9 }, { name: 'Security', use: 0.1 }] }));

  expect(steady(sample(2000, { engines: [{ name: '3D', use: 4 }, { name: 'Compute_0', use: 0 }] })).gpus?.[0]).toMatchObject({ use: 20, temp: 50, engines: [{ name: '3D', use: 4 }, { name: 'Compute_0', use: 0 }] });
  expect(steady(sample(3000, {})).gpus?.[0]).toMatchObject({ use: 20, temp: 50, engines: [{ name: '3D', use: 0 }, { name: 'Compute_0', use: 0 }] });
  const late = steady(sample(12_000, { use: 5 })).gpus?.[0];
  expect([late?.use, late?.temp]).toEqual([5, undefined]);
});
