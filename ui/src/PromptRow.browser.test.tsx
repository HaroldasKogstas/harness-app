import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { Draft } from '@harness/protocol/draft';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { keyMap } from '@harness/protocol/keys';
import './index.css';
import { AdminButton } from './AdminMark.tsx';
import { AutoCompact } from './AutoCompact.tsx';
import { SideChatButton } from './chat/SideChat.tsx';
import { KeepGoingButton } from './KeepGoingMark.tsx';
import { KeepWarmButton } from './KeepWarmMark.tsx';
import { KeyMap } from './keys.tsx';
import { PromptBox } from './PromptBox.tsx';
import { PromptRow, type RowMenu, type RowValues } from './PromptRow.tsx';

beforeEach(() => page.viewport(1280, 900));
afterEach(cleanup);

const empty: Draft = { parts: [], cursor: 0 };
const typed: Draft = { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 };
const short: RowValues = { permissionMode: 'auto', model: 'Opus 5.6', effort: 'max', fastMode: false };
const long: RowValues = { permissionMode: 'bypassPermissions', model: 'Sonnet 5.6', effort: 'medium', fastMode: true };

function Box({ width, values, draft, running, on, warm }: { width: number; values: RowValues; draft: Draft; running: boolean; on: boolean; warm?: KeepWarmView }) {
  const [open, setOpen] = useState<RowMenu | null>(null);
  const after = (
    <>
      <AutoCompact sessionId="s1" look="chip" />
      <KeepGoingButton planned={on} minutes={10} onToggle={() => {}} />
      <AdminButton view={on ? { state: 'on', since: 1 } : undefined} onToggle={() => {}} />
      <KeepWarmButton {...(warm === undefined ? { planned: on } : { view: warm })} hours={10} minutes={55} onToggle={() => {}} onMenu={() => {}} />
    </>
  );
  return (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div style={{ width, paddingTop: 600 }}>
        <PromptBox draft={draft} running={running} onSend={vi.fn()} onSave={vi.fn()} onPickFiles={async () => []} side={<SideChatButton tab="t1" sessionId="s1" />} row={<PromptRow values={values} defaults={short} after={after} open={open} onOpen={setOpen} onChange={vi.fn()} />} />
      </div>
    </KeyMap>
  );
}

function faults(): string[] {
  const line = screen.getByTestId('prompt-line');
  const box = line.getBoundingClientRect();
  const buttons = [...line.querySelectorAll<HTMLElement>('button')].map((button) => ({ button, at: button.getBoundingClientRect() })).filter(({ at }) => at.width > 0);
  const found = buttons.flatMap(({ button, at }) => {
    const name = button.getAttribute('aria-label') ?? '';
    return [
      ...(Math.abs(at.top + at.height / 2 - (box.top + box.height / 2)) > 1 ? [`${name} leaves the line`] : []),
      ...(at.left < box.left - 0.5 || at.right > box.right + 0.5 ? [`${name} leaves the box`] : []),
      ...([button, ...button.querySelectorAll<HTMLElement>('span')].some((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0) ? [`${name} is cut`] : []),
    ];
  });
  const overlaps = buttons.slice(1).flatMap(({ button, at }, index) => (at.left < (buttons[index]?.at.right ?? 0) - 0.5 ? [`${button.getAttribute('aria-label')} lies on the button before it`] : []));
  const last = buttons.at(-1);
  return [...found, ...overlaps, ...(last === undefined || Math.abs(last.at.right - box.right) > 0.5 ? ['the last button is not at the right end'] : [])];
}

test('at each width, the Prompt row is one line with no cut word, and Send or Stop is its last button', () => {
  const wrong: string[] = [];
  const forms = new Set<string>();
  for (const values of [short, long]) {
    for (const on of [false, true]) {
      for (const [draft, running] of [[empty, false], [typed, true], [empty, true]] as const) {
        for (let width = 250; width <= 900; width += 13) {
          const view = render(<Box width={width} values={values} draft={draft} running={running} on={on} />);
          forms.add(screen.getByTestId('prompt-row').dataset['form'] ?? '');
          wrong.push(...faults().map((fault) => `${width} px, ${values.permissionMode}, ${on ? 'on' : 'off'}, ${running ? 'running' : 'idle'}: ${fault}`));
          view.unmount();
        }
      }
    }
  }
  expect(wrong).toEqual([]);
  expect([...forms].sort()).toEqual(['middle', 'narrow', 'wide']);
});

test('the words of Keep warm take only the free room, so that Send and Stop stay in the box', async () => {
  const warm: KeepWarmView = { until: Date.now() + 8 * 60 * 60_000, minutes: 55, next: null, cacheAt: null, blocked: 'the cache is cold' };
  const settled = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 260));
  const inBox = (): string[] => faults().filter((fault) => fault !== 'Keep warm is cut');
  const wrong: string[] = [];
  const rooms = new Set<string>();
  const at = (width: number, draft = empty, running = false) => <Box width={width} values={short} draft={draft} running={running} on={false} warm={warm} />;
  const view = render(at(900));
  for (let width = 900; width >= 420; width -= 20) {
    for (const [draft, running] of [[empty, false], [empty, true], [typed, true]] as const) {
      view.rerender(at(width, draft, running));
      await settled();
      wrong.push(...inBox().map((fault) => `${width} px, ${running ? 'running' : 'idle'}: ${fault}`));
    }
    const words = screen.queryByTestId('keep-warm-toggle')?.querySelector<HTMLElement>('.warm-text');
    if (words != null) rooms.add(words.offsetWidth === 0 ? 'none' : words.offsetWidth < (words.firstElementChild as HTMLElement).offsetWidth ? 'short' : 'whole');
  }
  expect(wrong).toEqual([]);
  expect([...rooms]).toEqual(['whole', 'short', 'none']);
}, 60_000);

test('the Prompt row changes its form in the same frame as its box, and the first letter in a running Session does not change it', async () => {
  const at = (width: number, draft = empty) => <Box width={width} values={short} draft={draft} running on={false} />;
  const view = render(at(900));
  const shown: string[] = [];
  for (let width = 900; width >= 250; width -= 26) {
    view.rerender(at(width));
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const form = screen.getByTestId('prompt-row').dataset['form'] ?? '';
    const words = screen.getByTestId('prompt-row').textContent;
    if (shown.at(-1) !== form) shown.push(form);
    expect(faults()).toEqual([]);
    view.rerender(at(width, typed));
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    expect([width, screen.getByTestId('prompt-row').dataset['form'], screen.getByTestId('prompt-row').textContent]).toEqual([width, form, words]);
    expect(faults()).toEqual([]);
    view.rerender(at(width));
  }
  expect(shown).toEqual(['wide', 'middle', 'narrow']);
});

test('in a narrow box, one chip opens the options, a pick in a page goes back to them, and Esc closes one level at a time', async () => {
  render(<Box width={300} values={short} draft={empty} running={false} on={false} />);
  await userEvent.click(screen.getByRole('button', { name: 'Options: auto, Opus 5.6, max' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Effort: max' }));
  await userEvent.click(screen.getByRole('option', { name: 'high' }));
  expect(screen.getByRole('menuitem', { name: 'Effort: max' })).toBeTruthy();
  await userEvent.click(screen.getByRole('menuitem', { name: 'Permission mode: auto' }));
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('option')).toBeNull();
  expect(screen.getByRole('menuitemcheckbox', { name: 'Keep warm' })).toBeTruthy();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('menuitem')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt' }));
});
