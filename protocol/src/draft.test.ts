import { expect, test } from 'vitest';
import { draftOf, emptyDraft, joinDrafts, type Draft } from './draft.ts';

test('a carried Draft fills an empty Draft, and joins a Draft with text after a blank line, with its pasted texts numbered after the old ones', () => {
  expect(joinDrafts(emptyDraft, draftOf('Fix the build'))).toEqual({ parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 });
  expect(joinDrafts(draftOf('  '), draftOf('Fix'))).toEqual(draftOf('Fix'));
  const kept: Draft = { parts: [{ kind: 'text', text: 'Old' }, { kind: 'paste', id: 2, text: 'a\nb\nc\nd' }], cursor: 0 };
  const added: Draft = { parts: [{ kind: 'text', text: 'New' }, { kind: 'paste', id: 1, text: 'e\nf\ng\nh' }], cursor: 1 };
  expect(joinDrafts(kept, added)).toEqual({
    parts: [
      { kind: 'text', text: 'Old' },
      { kind: 'paste', id: 2, text: 'a\nb\nc\nd' },
      { kind: 'text', text: '\n\nNew' },
      { kind: 'paste', id: 3, text: 'e\nf\ng\nh' },
    ],
    cursor: 10,
  });
});
