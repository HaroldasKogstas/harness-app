import { expect, test } from 'vitest';
import { noUpdate } from '@harness/protocol/update';
import { updateItems } from './update-item.ts';

test('the tray menu has Update Harness only when an update is ready, and Updating… while it runs', () => {
  const clicks: string[] = [];
  const click = (): number => clicks.push('update');
  expect(updateItems(noUpdate, click)).toEqual([]);
  const [ready] = updateItems({ ...noUpdate, available: true }, click);
  expect(ready).toMatchObject({ label: 'Update Harness', enabled: true });
  ready?.click?.();
  expect(clicks).toEqual(['update']);
  expect(updateItems({ ...noUpdate, available: true, running: true }, click)).toEqual([{ label: 'Updating…', enabled: false }]);
  expect(updateItems({ ...noUpdate, running: true }, click)).toEqual([{ label: 'Updating…', enabled: false }]);
});
