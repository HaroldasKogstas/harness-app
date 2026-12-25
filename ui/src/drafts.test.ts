import { renderHook } from '@testing-library/react';
import { expect, onTestFinished, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { createDraftLink, useDraft, type KeptDraft } from './drafts.ts';

const draft = (text: string) => ({ parts: [{ kind: 'text' as const, text }], cursor: text.length });

test('a Draft save that the engine server did not confirm goes out again after a reconnect, with its age, before the Draft loads again', () => {
  vi.useFakeTimers({ now: 1_000 });
  onTestFinished(() => void vi.useRealTimers());
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.watch('tab-1', () => {});
  link.save('tab-1', draft('Typed right before the restart'));
  sent.length = 0;

  vi.setSystemTime(9_000);
  link.resync();
  vi.setSystemTime(12_000);
  link.resync();

  expect(sent).toEqual([
    { type: 'save-draft', owner: 'tab-1', draft: draft('Typed right before the restart'), mark: 'draft:2', age: 8_000 },
    { type: 'draft-load', owner: 'tab-1', n: 2 },
    { type: 'save-draft', owner: 'tab-1', draft: draft('Typed right before the restart'), mark: 'draft:3', age: 11_000 },
    { type: 'draft-load', owner: 'tab-1', n: 3 },
  ]);
});

test('each Draft save of a page has the ID of the page and a number that grows, also when it goes out again', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message), undefined, undefined, 'page-1');
  link.save('s1', draft('Fix'));
  link.save('s1', draft('Fix the build'));
  link.resync();
  expect(sent.map((message) => (message.type === 'save-draft' ? message.by : null))).toEqual([1, 2, 3].map((n) => ({ page: 'page-1', n })));
});

test('a Draft save that the engine server confirmed does not go out again after a reconnect, so it never replaces a newer text of another window; an old confirm does not count for a newer save', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.save('s1', draft('Fix'));
  link.save('s1', draft('Fix the build'));
  link.save('s2', draft('Add a test'));
  const marks = sent.map((message) => (message.type === 'save-draft' ? (message.mark ?? '') : ''));
  link.receive({ type: 'got', held: marks[0] ?? '' });
  link.receive({ type: 'got', held: marks[2] ?? '' });
  sent.length = 0;

  link.resync();

  expect(sent.map((message) => (message.type === 'save-draft' ? [message.owner, message.draft] : message.type))).toEqual([['s1', draft('Fix the build')]]);
});

test('a text that you typed with no connection stays after the end of the app, and goes to the engine server at the next start; a confirmed one does not stay', () => {
  vi.useFakeTimers({ now: 1_000 });
  onTestFinished(() => void vi.useRealTimers());
  let rows: readonly KeptDraft[] = [];
  const shelf = { read: () => [...rows], write: (next: readonly KeptDraft[]) => void (rows = structuredClone(next)) };
  const before = createDraftLink(() => {}, () => {}, shelf);
  before.save('s1', draft('Fix the build'));
  before.save('s2', draft('Add a test'));
  before.receive({ type: 'got', held: 'draft:2' });

  vi.setSystemTime(61_000);
  const sent: ClientMessage[] = [];
  const after = createDraftLink((message) => void sent.push(message), () => {}, shelf);
  after.resync();
  expect(sent).toEqual([{ type: 'save-draft', owner: 's1', draft: draft('Fix the build'), mark: 'draft:1', age: 60_000 }]);
  after.receive({ type: 'got', held: 'draft:1' });
  expect(rows).toEqual([]);
});

test('a Draft that the engine server sent after a save is the newer one, so the save does not go out again', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.watch('tab-1', () => {});
  link.save('tab-1', draft('Sent as a Prompt'));
  link.receive({ type: 'draft', owner: 'tab-1', draft: { parts: [], cursor: 0 } });
  sent.length = 0;

  link.resync();

  expect(sent).toEqual([{ type: 'draft-load', owner: 'tab-1', n: 2 }]);
});

test('an answer to a Draft load that repeats the Draft that the window already has does not reach the Prompt box, but a changed Draft and a Draft that the engine server sends on purpose do', () => {
  const link = createDraftLink(() => {});
  const shown = vi.fn();
  link.watch('tab-1', shown);
  link.save('tab-1', draft('Saved'));

  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('Saved'), load: true });
  expect(shown).not.toHaveBeenCalled();

  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('Saved') });
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('Changed while away'), load: true });
  expect(shown.mock.calls).toEqual([[draft('Saved')], [draft('Changed while away')]]);
});

test('a text that you typed in another window comes into the box, but never over a text of this window that is on its way, and the same text does not draw the box again', () => {
  const link = createDraftLink(() => {});
  const shown = vi.fn();
  link.watch('s1', shown);
  link.save('s1', draft('Fix the'));
  link.receive({ type: 'draft', owner: 's1', draft: draft('Typed on the phone'), typed: true });
  expect(shown).not.toHaveBeenCalled();
  expect(link.known('s1')).toEqual(draft('Fix the'));

  link.receive({ type: 'got', held: 'draft:1' });
  link.receive({ type: 'draft', owner: 's1', draft: { ...draft('Fix the'), cursor: 2 }, typed: true });
  expect(shown).not.toHaveBeenCalled();
  link.receive({ type: 'draft', owner: 's1', draft: { parts: [], cursor: 0 }, typed: true });
  expect(shown.mock.calls).toEqual([[{ parts: [], cursor: 0 }]]);
});

test('a Prompt box that opens again gets the Draft that the window already has at once, before the engine server answers its load', () => {
  const link = createDraftLink(() => {});
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('From the engine server'), load: true });
  link.save('tab-1', draft('Typed before the switch'));

  expect(renderHook(() => useDraft(link, 'tab-1')).result.current).toEqual(draft('Typed before the switch'));
  expect(renderHook(() => useDraft(link, 'tab-2')).result.current).toBeNull();
});

test('a box that closes keeps the place of its cursor for the next box with the same text, also after the engine server answers the load with the older place', () => {
  const link = createDraftLink(() => {});
  const shown = vi.fn();
  link.save('s1', { ...draft('One\nTwo\nThree'), cursor: 3 });
  link.leave('s1', { ...draft('One\nTwo\nThree'), cursor: 13 });
  link.leave('s1', { ...draft('An older Prompt'), cursor: 5 });
  expect(link.known('s1')?.cursor).toBe(13);

  link.watch('s1', shown);
  link.receive({ type: 'draft', owner: 's1', draft: { ...draft('One\nTwo\nThree'), cursor: 3 }, load: true });
  expect(shown).not.toHaveBeenCalled();
  expect(link.known('s1')?.cursor).toBe(13);
});

test('an answer to a Draft load that the engine server sent before it got a newer save of the window is old, so it neither reaches the Prompt box nor replaces the Draft that the window has', () => {
  const link = createDraftLink(() => {});
  const shown = vi.fn();
  link.watch('tab-1', shown);
  link.save('tab-1', draft('A'));
  link.watch('tab-1', shown);
  link.save('tab-1', draft('AB'));

  link.receive({ type: 'draft', owner: 'tab-1', draft: { parts: [], cursor: 0 }, load: true, n: 1 });
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('A'), load: true, n: 2 });
  expect(shown).not.toHaveBeenCalled();
  expect(link.known('tab-1')).toEqual(draft('AB'));

  link.watch('tab-1', shown);
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('Changed in another window'), load: true, n: 3 });
  expect(shown.mock.calls).toEqual([[draft('Changed in another window')]]);
});

test('after the connection drops, the answer to a Draft load that went out twice does not replace the text that you typed after the first answer', () => {
  const posted: ClientMessage[] = [];
  const link = createDraftLink((message) => void posted.push(message));
  const shown = vi.fn();
  link.watch('s1', shown);
  link.resync();
  const [first, second] = posted.filter((message) => message.type === 'draft-load').map((message) => ({ type: 'draft', owner: 's1', draft: draft('Old'), load: true, n: message.n }) as const);
  if (first === undefined || second === undefined) throw new Error('two loads go out');

  link.receive(first);
  expect(shown).not.toHaveBeenCalled();
  link.receive(second);
  expect(shown.mock.calls).toEqual([[draft('Old')]]);
  link.put('s1', draft('Old and new'));
  link.receive(first);
  link.receive(second);
  expect(link.known('s1')).toEqual(draft('Old and new'));
});

test('the text after the first Prompt of a New Session form goes to the box of the new Session, also the last letters that the old box saves when it closes', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.save('tab:1', draft('Fix the bui'));
  link.sent('tab:1');
  link.moved('tab:1', 's1');
  expect(link.known('s1')).toBeNull();

  link.watch('tab:2', () => {});
  link.sent('tab:2');
  link.save('tab:2', draft('Then'));
  link.moved('tab:2', 's2');
  expect(link.known('s2')).toEqual(draft('Then'));
  link.save('tab:2', draft('Then run'));
  const { result } = renderHook(() => useDraft(link, 's2'));
  expect(result.current).toEqual(draft('Then run'));
  expect(sent.filter((message) => message.type === 'save-draft').map(({ owner, draft: saved }) => [owner, saved])).toEqual([
    ['tab:1', draft('Fix the bui')],
    ['tab:2', draft('Then')],
    ['s2', draft('Then')],
    ['s2', draft('Then run')],
  ]);
});

test('a Prompt that the engine server gave back to the form, a form with a stash, and a form that another window sent leave the Draft of the new Session to the engine server', () => {
  const link = createDraftLink(() => {});
  link.sent('tab:1');
  link.receive({ type: 'draft', owner: 'tab:1', draft: draft('Fix the build') });
  link.moved('tab:1', 's1');
  link.receive({ type: 'stash', owner: 'tab:2', parts: draft('Later').parts });
  link.sent('tab:2');
  link.save('tab:2', draft('Then'));
  link.moved('tab:2', 's2');
  link.save('tab:3', draft('Typed in this window'));
  link.moved('tab:3', 's3');
  expect(['s1', 's2', 's3'].map((session) => link.known(session))).toEqual([null, null, null]);
});
