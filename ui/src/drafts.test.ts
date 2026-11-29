import { renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { createDraftLink, useDraft } from './drafts.ts';

const draft = (text: string) => ({ parts: [{ kind: 'text' as const, text }], cursor: text.length });

test('a Draft save that the engine server did not confirm goes out again after a reconnect, before the Draft loads again', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.watch('tab-1', () => {});
  link.save('tab-1', draft('Typed right before the restart'));
  sent.length = 0;

  link.resync();

  expect(sent).toEqual([
    { type: 'save-draft', owner: 'tab-1', draft: draft('Typed right before the restart') },
    { type: 'draft-load', owner: 'tab-1' },
  ]);
});

test('a Draft that the engine server sent after a save is the newer one, so the save does not go out again', () => {
  const sent: ClientMessage[] = [];
  const link = createDraftLink((message) => void sent.push(message));
  link.watch('tab-1', () => {});
  link.save('tab-1', draft('Sent as a Prompt'));
  link.receive({ type: 'draft', owner: 'tab-1', draft: { parts: [], cursor: 0 } });
  sent.length = 0;

  link.resync();

  expect(sent).toEqual([{ type: 'draft-load', owner: 'tab-1' }]);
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

test('a Prompt box that opens again gets the Draft that the window already has at once, before the engine server answers its load', () => {
  const link = createDraftLink(() => {});
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('From the engine server'), load: true });
  link.save('tab-1', draft('Typed before the switch'));

  expect(renderHook(() => useDraft(link, 'tab-1')).result.current).toEqual(draft('Typed before the switch'));
  expect(renderHook(() => useDraft(link, 'tab-2')).result.current).toBeNull();
});

test('an answer to a Draft load that the engine server sent before it got a newer save of the window is old, so it neither reaches the Prompt box nor replaces the Draft that the window has', () => {
  const link = createDraftLink(() => {});
  const shown = vi.fn();
  link.watch('tab-1', shown);
  link.save('tab-1', draft('A'));
  link.watch('tab-1', shown);
  link.save('tab-1', draft('AB'));

  link.receive({ type: 'draft', owner: 'tab-1', draft: { parts: [], cursor: 0 }, load: true });
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('A'), load: true });
  expect(shown).not.toHaveBeenCalled();
  expect(link.known('tab-1')).toEqual(draft('AB'));

  link.watch('tab-1', shown);
  link.receive({ type: 'draft', owner: 'tab-1', draft: draft('Changed in another window'), load: true });
  expect(shown.mock.calls).toEqual([[draft('Changed in another window')]]);
});
