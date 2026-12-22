import { expect, test } from 'vitest';
import { cleanHidden, draftOf, emptyDraft, fileKind, joinDrafts, type Draft } from './draft.ts';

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

test('the clean step takes out hidden characters and keeps the joiner inside an emoji', () => {
  const clean = (text: string) => cleanHidden([{ kind: 'text', text }]);
  expect(clean('Fix\u200B the\u202E build')).toEqual({ parts: [{ kind: 'text', text: 'Fix the build' }], removed: 2 });
  expect(clean('\u{1F468}\u200D\u{1F469}\u200D\u{1F467} and \u{1F3F3}\uFE0F\u200D\u{1F308}')).toMatchObject({ removed: 0 });
  expect(clean('a\u200Db')).toMatchObject({ removed: 1 });
});

test('only an image that the API takes goes as an image: another type would make each later Turn of the Session fail', () => {
  expect(['image/png', 'image/jpeg', 'image/gif', 'image/webp'].map((mime) => fileKind({ mime }))).toEqual(['image', 'image', 'image', 'image']);
  expect(['image/svg+xml', 'image/bmp', 'image/avif', 'image/heic', 'image/tiff', 'application/pdf'].map((mime) => fileKind({ mime }))).toEqual(Array(6).fill('other'));
  expect(fileKind({ mime: 'audio/wav' })).toBe('audio');
});
