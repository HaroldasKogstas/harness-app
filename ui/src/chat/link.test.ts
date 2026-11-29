import { expect, test } from 'vitest';
import { createChatLink } from './link.ts';

test('a lost connection ends the tool output, tool detail, and find requests that wait for an answer', async () => {
  const link = createChatLink(() => {});
  const output = link.output('s1', 't1');
  const detail = link.detail('s1', 't1');
  const hits = link.watch('s1', () => {}).find('zebra');

  link.fail();

  expect(await Promise.all([output, detail, hits])).toEqual([null, null, []]);
});
