import { expect, test } from 'vitest';
import { mentioned, mentionQuery, mentionRows } from './MentionMenu.tsx';

const items = [
  { kind: 'file', label: 'docs/my notes.md', insert: '@"docs/my notes.md"' },
  { kind: 'file', label: 'src/grill-me_v2.test.ts', insert: '@src/grill-me_v2.test.ts' },
];

const draft = (text: string) => ({ parts: [{ kind: 'text' as const, text }], cursor: text.length });

test('an @ query keeps its "-", "_", and ".", and an @" query holds a space until its end', () => {
  expect(mentionRows(items, mentionQuery(draft('see @grill-me_v2.te'))).map((item) => item.label)).toEqual(['src/grill-me_v2.test.ts']);
  const quoted = mentionQuery(draft('see @"my no'));
  expect(quoted).toEqual({ query: 'my no', range: '', from: 4 });
  expect(mentionRows(items, quoted).map((item) => item.label)).toEqual(['docs/my notes.md']);
  expect(mentioned(draft('see @"my no'), { query: 'my no', range: '', from: 4 }, items[0] as (typeof items)[number]).parts).toEqual([{ kind: 'text', text: 'see @"docs/my notes.md" ' }]);
});
