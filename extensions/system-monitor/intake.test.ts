import { expect, test } from 'vitest';
import type { SystemSample } from '@harness/extension-api';
import { createIntake } from './intake.ts';

const sample = (t: number, use = 5): SystemSample => ({ t, interval: 1000, cpu: { use, logical: 8 } });

test('each PC keeps its own last sample and its own clock, and two Modules that read the same sample get the same one', () => {
  const intake = createIntake();
  expect(intake.last('laptop')).toBeNull();
  intake.take('laptop', sample(5000), 9000);
  const first = intake.take('laptop', sample(6000, 7), 10_100);
  expect(first).toMatchObject({ sample: { t: 6000, cpu: { use: 7 } }, clock: { gap: 4100, late: 0 } });
  expect(intake.take('laptop', sample(6000, 7), 10_500)).toBe(first);
  expect(intake.take('desk', sample(10_000, 30), 10_010)).toMatchObject({ sample: { cpu: { use: 30 } }, clock: { gap: 0, late: 0 } });
  expect(intake.last('laptop')).toBe(first);
});

test('an older sample changes nothing, such as the one that a Module out of sight still holds, and a clock that was set back starts again', () => {
  const intake = createIntake();
  intake.take('laptop', sample(80_000), 99_050);
  intake.take('laptop', sample(100_000), 100_050);
  const newest = intake.take('laptop', sample(101_000, 9), 101_050);
  expect(intake.take('laptop', sample(100_000), 101_060)).toBe(newest);
  expect(intake.take('laptop', sample(80_000), 99_050)).toBe(newest);
  intake.take('laptop', sample(50_000, 1), 102_050);
  expect(intake.take('laptop', sample(51_000, 2), 103_050)).toMatchObject({ sample: { t: 51_000, cpu: { use: 2 } }, clock: { gap: 52_050, late: 0 } });
});
