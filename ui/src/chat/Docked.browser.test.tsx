import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { QuestionWait, WaitAnswer } from '@harness/protocol/waits';
import '../index.css';
import { KeyMap } from '../keys.tsx';
import { PromptBox } from '../PromptBox.tsx';
import { DockedArea, WaitCard, type CardHandlers } from './Docked.tsx';

afterEach(cleanup);

const asked: QuestionWait = {
  kind: 'question',
  id: 'toolu_other_edit',
  questions: [
    { question: 'Which file?', header: 'File', options: [{ label: 'a.ts', description: '' }, { label: 'b.ts', description: '' }], multiSelect: false },
    { question: 'Which checks?', header: 'Checks', options: [{ label: 'lint', description: '' }, { label: 'types', description: '' }], multiSelect: true },
  ],
};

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
