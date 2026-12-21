import { useSyncExternalStore, type ButtonHTMLAttributes } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { CheckProps } from '@harness/extension-api';
import { s1Settings, s2Settings, s3Settings, s4Settings } from '../shared.ts';
import { CommitBox } from './CommitBox.tsx';
import type { RegionProps } from './Page.tsx';

afterEach(cleanup);

const repo = 'c:\\work\\demo';

function fakeRegion() {
  const empty = { subject: '', description: '', amend: false, template: null, last: null, authors: [], recent: [], prepareHook: false };
  let box: typeof empty = empty;
  const listeners = new Set<() => void>();
  const push = (subject: string): void => {
    box = { ...empty, subject };
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const saves: Array<{ subject: string; done(): void }> = [];
  const call = vi.fn(
    (action: string, input: { subject: string }) =>
      new Promise<null>((resolve) => {
        if (action === 'setDraft') saves.push({ subject: input.subject, done: () => resolve(null) });
        else resolve(null);
      }),
  );
  const settings = { ...s1Settings, ...s2Settings, ...s3Settings, ...s4Settings } as Record<string, { parse(value: unknown): unknown }>;
  const api = {
    name: 'git',
    call,
    notice: vi.fn(),
    openMenu: vi.fn(),
    useData: (name: string) => {
      const value = useSyncExternalStore(subscribe, () => box);
      if (name === 'commitBox') return value;
      if (name === 'repo') return { bare: false, counts: { conflicted: 0 }, head: { sha: 'abc', detached: false }, state: null, upstream: null };
      if (name === 'status') return { staged: [{ path: 'a.txt' }], unstaged: [], conflicted: [], more: { staged: 0, unstaged: 0 } };
      if (name === 'operations') return [];
      return undefined;
    },
    useSetting: (name: string) => settings[name]?.parse(undefined),
    useSpellCheck: () => false,
    Checkbox: ({ checked, onChange, children }: CheckProps) => (
      <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)}>
        {children}
      </button>
    ),
    BusyButton: ({ busy: _busy, busyText: _busyText, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyText?: string }) => <button {...props} />,
  } as unknown as RegionProps['api'];
  const region: RegionProps = { api, page: { repo, view: 'changes' } as RegionProps['page'], setPage: vi.fn() };
  return { region, push, saves };
}

test('a commit message typed right before a switch of the view stays in the box when the box shows again, also while the engine server still sends the older draft', async () => {
  const { region, push, saves } = fakeRegion();
  const shown = render(<CommitBox {...region} />);
  fireEvent.change(screen.getByLabelText('Commit subject'), { target: { value: 'Fix the' } });
  shown.unmount();
  expect(saves.map((save) => save.subject)).toEqual(['Fix the']);
  await act(async () => saves[0]?.done());

  render(<CommitBox {...region} />);
  const subject = screen.getByLabelText<HTMLInputElement>('Commit subject');
  expect(subject.value).toBe('Fix the');
  fireEvent.change(subject, { target: { value: 'Fix the build' } });
  await act(async () => push('Fix the'));
  expect(subject.value).toBe('Fix the build');
});
