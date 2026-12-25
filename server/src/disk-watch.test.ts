import { expect, test } from 'vitest';
import { createDiskWatch } from './disk-watch.ts';

const gb = 1024 ** 3;

test('a drive with less than 1 GB free gives one notice for its folders, and the notice goes when 1.5 GB are free', async () => {
  let free = 5 * gb;
  const asked: string[] = [];
  const told: string[] = [];
  const watch = createDiskWatch(['C:\\work\\demo', 'c:\\data'], (text) => told.push(text), (drive) => {
    asked.push(drive);
    return Promise.resolve(free);
  });
  let changes = 0;
  watch.subscribe(() => changes++);

  await watch.check();
  expect(asked).toEqual(['C:\\']);
  expect(watch.notice()).toBeNull();

  free = 0.9 * gb;
  await watch.check();
  expect(watch.notice()).toMatch(/^C: has less than 1 GB free\. Free some space now/);
  free = 1.2 * gb;
  await watch.check();
  expect(watch.notice()).not.toBeNull();
  expect(told).toHaveLength(1);

  free = 2 * gb;
  await watch.check();
  expect(watch.notice()).toBeNull();
  expect(changes).toBe(2);
});

test('a drive that Windows cannot read changes nothing', async () => {
  const watch = createDiskWatch(['Z:\\gone'], () => {}, () => Promise.resolve(null));
  await watch.check();
  expect(watch.notice()).toBeNull();
});
