import { expect, test } from 'vitest';
import type { TranscriptLine } from '@harness/extension-api';
import { linesRows } from './rows.ts';

test('a Prompt that Claude reads in the middle of a Turn is a row of the kind of your Prompts', () => {
  const line: TranscriptLine = { uuid: 'q1', parent: 'r1', type: 'attachment', kind: 'queued-prompt', sidePath: false, content: 'Also run the tests.' };

  expect(linesRows([line], false)).toEqual([{ uuid: 'q1', block: 0, kind: 'prompt', text: 'Also run the tests.' }]);
});
