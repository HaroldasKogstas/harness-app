import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { PendingWait, QuestionWait, WaitAnswer } from '@harness/protocol/waits';
import '../index.css';
import '../compact/phone.css';
import '../compact/chat.css';
import { KeyMap } from '../keys.tsx';
import { PromptBox } from '../PromptBox.tsx';
import { DockedArea, holdsPrompt, WaitCard, type CardHandlers } from './Docked.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const asked: QuestionWait = {
  kind: 'question',
  id: 'toolu_other_edit',
  questions: [
    { question: 'Which file?', header: 'File', options: [{ label: 'a.ts', description: '' }, { label: 'b.ts', description: '' }], multiSelect: false },
    { question: 'Which checks?', header: 'Checks', options: [{ label: 'lint', description: '' }, { label: 'types', description: '' }], multiSelect: true },
  ],
};

test('a text that you began before the card came stays a Prompt: the card does not take it, a pick keeps it, Enter sends it, and the next text is the answer', async () => {
  const wait: QuestionWait = { ...asked, id: 'toolu_late' };
  const sent: string[] = [];
  const handlers: { current: CardHandlers | null } = { current: null };
  const shown = (open: boolean) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={open && <WaitCard wait={wait} project="demo" onAnswer={() => {}} />} wait={open ? wait.id : null} handlers={handlers}>
        <PromptBox
          draft={empty}
          card={open ? 'answer' : false}
          running
          onSend={(draft) => {
            const text = draft.parts.map((part) => (part.kind === 'text' ? part.text : '')).join('');
            if (holdsPrompt(wait.id)) sent.push(text);
            else handlers.current?.text?.(text);
          }}
          onSave={() => {}}
        />
      </DockedArea>
    </KeyMap>
  );
  const empty = { parts: [], cursor: 0 };
  const { rerender } = render(shown(false));
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const chosen = (): string[] => screen.getAllByRole('option').flatMap((option) => (option.getAttribute('aria-checked') === 'true' ? [option.textContent ?? ''] : []));
  await userEvent.keyboard('Also, look');
  rerender(shown(true));
  await vi.waitFor(() => expect(screen.getByTestId('prompt-first')).toBeTruthy());
  await userEvent.keyboard(' at b.ts');
  expect(chosen()).toEqual([]);

  await userEvent.click(screen.getByRole('option', { name: /a.ts/ }));
  expect([screen.getByTestId('step-count').textContent, box.textContent]).toEqual(['2 of 2', 'Also, look at b.ts']);
  await userEvent.keyboard('{Enter}');
  expect([sent, box.textContent]).toEqual([['Also, look at b.ts'], '']);

  await userEvent.keyboard('my own');
  await vi.waitFor(() => expect(screen.getByTestId('other-text').textContent).toBe('my own'));
  expect(screen.queryByTestId('prompt-first')).toBeNull();
});

test('an Other answer comes back into the Prompt box with the cursor at its end, by Back, by a step chip, and by Other again after a choice, so a key adds to it', async () => {
  const answers: WaitAnswer[] = [];
  const handlers: { current: CardHandlers | null } = { current: null };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={<WaitCard wait={asked} project="demo" onAnswer={(answer) => answers.push(answer)} />} handlers={handlers}>
        <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={(draft) => handlers.current?.text?.(draft.parts.map((part) => (part.kind === 'text' ? part.text : '')).join(''))} onSave={() => {}} />
      </DockedArea>
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const step = (): string => screen.getByTestId('step-count').textContent ?? '';
  const other = (): string => screen.getByTestId('other-text').textContent ?? '';

  box.focus();
  await userEvent.click(screen.getByRole('option', { name: /^Other/ }));
  await userEvent.keyboard('abc');
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(step()).toBe('2 of 2');
  expect(box.textContent).toBe('');

  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(step()).toBe('1 of 2');
  expect(box.textContent).toBe('abc');
  await userEvent.keyboard('d');
  expect(box.textContent).toBe('abcd');
  await userEvent.keyboard('{Backspace}');
  expect(box.textContent).toBe('abc');
  expect(other()).toBe('abc');

  await userEvent.click(screen.getByRole('option', { name: /a\.ts/ }));
  expect(step()).toBe('2 of 2');
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(box.textContent).toBe('');
  await userEvent.keyboard('3');
  expect(box.textContent).toBe('abc');
  await userEvent.keyboard('{Enter}');
  expect(step()).toBe('2 of 2');

  await userEvent.click(screen.getByRole('option', { name: /lint/ }));
  await userEvent.click(screen.getByRole('option', { name: /^Other/ }));
  await userEvent.keyboard('xy');
  await userEvent.click(screen.getByText('File'));
  expect(step()).toBe('1 of 2');
  expect(box.textContent).toBe('abc');
  await userEvent.click(screen.getByText('Checks'));
  expect(step()).toBe('2 of 2');
  expect(box.textContent).toBe('xy');
  await userEvent.keyboard('z');
  expect(other()).toBe('xyz');
  await userEvent.click(screen.getByRole('option', { name: /^Other/ }));
  expect(box.textContent).toBe('');
  await userEvent.click(screen.getByRole('option', { name: /^Other/ }));
  expect(box.textContent).toBe('xyz');
  await userEvent.keyboard('{Enter}');

  expect(answers).toEqual([{ answers: { 'Which file?': 'abc', 'Which checks?': 'lint, xyz' } }]);
});

test('on a touch screen the button of the card sends your own words and closes the keyboard, and a choice opens no keyboard for the next question', async () => {
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query === '(pointer: coarse)' ? ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real(query)));
  const answers: WaitAnswer[] = [];
  const handlers: { current: CardHandlers | null } = { current: null };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={<WaitCard wait={{ ...asked, id: 'toolu_touch' }} project="demo" onAnswer={(answer) => answers.push(answer)} />} handlers={handlers}>
        <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={(draft) => handlers.current?.text?.(draft.parts.map((part) => (part.kind === 'text' ? part.text : '')).join(''))} onSave={() => {}} />
      </DockedArea>
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const step = (): string => screen.getByTestId('step-count').textContent ?? '';
  const pick = async (name: RegExp): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 720));
    await userEvent.click(screen.getByRole('option', { name }));
  };

  await pick(/a\.ts/);
  expect(step()).toBe('2 of 2');
  expect(document.activeElement).not.toBe(box);
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  await pick(/^Other/);
  expect(document.activeElement).toBe(box);
  await userEvent.keyboard('abc');
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(step()).toBe('2 of 2');
  expect(document.activeElement).not.toBe(box);
  await pick(/lint/);
  await userEvent.click(screen.getByRole('button', { name: /^Send answers/ }));
  expect(answers).toEqual([{ answers: { 'Which file?': 'abc', 'Which checks?': 'lint' } }]);
});

test('on the phone each question starts at its top, also after a scroll in the question before it', async () => {
  document.documentElement.dataset['phone'] = '';
  onTestFinished(() => {
    delete document.documentElement.dataset['phone'];
  });
  const long = Array.from({ length: 6 }, (_, index) => ({ label: `Choice ${index + 1}`, description: 'This choice changes one part of the clock and keeps the other parts as they are.' }));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div className="chat-foot flex w-[360px] flex-col" style={{ height: 360 }}>
        <div className="flex min-h-0 flex-col">
          <div className="flex min-h-0 flex-col">
            <DockedArea card={<WaitCard wait={{ kind: 'question', id: 'toolu_top', questions: ['First', 'Second'].map((header) => ({ question: `${header} question?`, header, options: long, multiSelect: false })) }} project="demo" onAnswer={() => {}} />}>
              <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={() => {}} onSave={() => {}} />
            </DockedArea>
          </div>
        </div>
      </div>
    </KeyMap>,
  );
  const card = screen.getByRole('region', { name: 'Question' });

  card.scrollTop = 200;
  expect(card.scrollTop).toBe(200);
  await userEvent.click(screen.getByRole('option', { name: /^Choice 5/ }));
  expect(screen.getByText('Second question?')).toBeDefined();
  expect(card.scrollTop).toBe(0);
});

test('on the phone, the Prompt box gives its room to the card while you type in a field of the card, and in a very low window the text of the card stands under no fixed row', async () => {
  await page.viewport(800, 200);
  onTestFinished(() => {
    delete document.documentElement.dataset['phone'];
    delete document.documentElement.dataset['keyboard'];
  });
  const field = { name: 'title', title: 'Title', type: 'text' as const, required: true, description: null, choices: [] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div className="chat-foot flex flex-col" style={{ height: 130 }}>
        <div className="flex min-h-0 flex-col">
          <div className="flex min-h-0 flex-col">
            <DockedArea card={<WaitCard wait={{ kind: 'form', id: 'toolu_form', server: 'docs', message: 'Tell me where the page goes.', url: null, fields: [field] }} project="demo" onAnswer={() => {}} />}>
              <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={() => {}} onSave={() => {}} />
            </DockedArea>
          </div>
        </div>
      </div>
    </KeyMap>,
  );
  document.documentElement.dataset['phone'] = '';
  document.documentElement.dataset['keyboard'] = '';
  const box = screen.getByTestId('prompt-box');
  const input = screen.getByRole('textbox', { name: 'Title *' });

  expect(box.checkVisibility()).toBe(true);
  act(() => input.focus());
  expect(box.checkVisibility()).toBe(false);
  input.scrollIntoView({ block: 'nearest' });
  const { left, top, width, bottom } = input.getBoundingClientRect();
  for (const y of [top + 4, bottom - 4]) expect(document.elementFromPoint(left + width / 2, y)).toBe(input);
  act(() => input.blur());
  expect(box.checkVisibility()).toBe(true);
});

const steps = Array.from({ length: 40 }, (_, index) => `${index + 1}. Change part ${index + 1} of the clock.`).join('\n');

const tall: Array<[string, PendingWait]> = [
  ['plan', { kind: 'plan', id: 'toolu_tall_plan', plan: steps, file: null }],
  ['command', { kind: 'permission', id: 'toolu_tall_command', tool: 'Bash', target: steps, input: { command: steps }, reason: 'This command changes a remote.' }],
  ['question', { kind: 'question', id: 'toolu_tall_question', questions: [{ question: 'Which part first?', header: 'Part', options: Array.from({ length: 4 }, (_, index) => ({ label: `Part ${index + 1}`, description: steps.slice(0, 400) })), multiSelect: true }] }],
];

test.each(tall)('a tall %s card in a low window scrolls its text, and its title, its answers, and the Prompt box stay in view', (_, wait) => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="room" className="flex w-[720px] flex-col" style={{ height: 420 }}>
        <DockedArea card={<WaitCard wait={wait} project="demo" onAnswer={() => {}} />}>
          <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={() => {}} onSave={() => {}} />
        </DockedArea>
      </div>
    </KeyMap>,
  );
  const room = screen.getByTestId('room').getBoundingClientRect();
  const card = screen.getByRole('region').getBoundingClientRect();
  const inRoom = (element: HTMLElement): boolean => element.getBoundingClientRect().top >= room.top && element.getBoundingClientRect().bottom <= room.bottom;

  expect(inRoom(screen.getByTestId('prompt-box'))).toBe(true);
  expect(inRoom(screen.getByRole('heading', { level: 2 }))).toBe(true);
  expect(card.bottom).toBeLessThan(screen.getByTestId('prompt-box').getBoundingClientRect().top);
  const last = wait.kind === 'question' ? screen.getByRole('button', { name: /^Send answers/ }) : screen.getAllByRole('option').at(-1) as HTMLElement;
  expect(last.getBoundingClientRect().bottom).toBeLessThan(card.bottom);
  for (const option of screen.getAllByRole('option')) expect(option.scrollHeight).toBeLessThanOrEqual(option.clientHeight);
});

test('in shell mode a number key types into the Prompt box and does not pick a card answer, because the box holds the ! of a shell command', async () => {
  const answers: WaitAnswer[] = [];
  const handlers: { current: CardHandlers | null } = { current: null };
  const permission = { kind: 'permission' as const, id: 'toolu_shell_digit', tool: 'Bash', target: 'npm run build', input: { command: 'npm run build' }, reason: null };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={<WaitCard wait={permission} project="demo" onAnswer={(answer) => answers.push(answer)} />} handlers={handlers}>
        <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={() => {}} onSave={() => {}} />
      </DockedArea>
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  box.focus();
  await userEvent.keyboard('!');
  expect(screen.getByTestId('shell-label')).toBeDefined();
  await userEvent.keyboard('1');
  expect(answers).toEqual([]);
  expect(box.textContent).toBe('1');
});
