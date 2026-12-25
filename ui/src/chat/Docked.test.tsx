import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { resetTime } from '@harness/protocol/usage';
import type { PendingWait, PermissionWait, QuestionWait, WaitAnswer } from '@harness/protocol/waits';
import type { ChatRendererProps } from '@harness/extension-api';
import { KeyMap } from '../keys.tsx';
import { PromptBox } from '../PromptBox.tsx';
import { ChatContext } from './context.ts';
import { ContinueBanner, continueLimitMs, DockedArea, keepCards, LimitNotice, usagePage, WaitCard, WaitCards, type CardHandlers } from './Docked.tsx';

afterEach(cleanup);

const wait: PermissionWait = { kind: 'permission', id: 'toolu_1', tool: 'Bash', target: 'git push', input: { command: 'git push' }, reason: 'git push changes the remote.' };

function renderCard(text = '', shown: PendingWait = wait) {
  const answers: WaitAnswer[] = [];
  const handlers: { current: CardHandlers | null } = { current: null };
  const onSend = vi.fn((draft: { parts: { text: string }[] }) => handlers.current?.text?.(draft.parts.map((part) => part.text).join('')));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={<WaitCard wait={shown} project="demo" onAnswer={(answer) => answers.push(answer)} />} handlers={handlers} notes={[{ key: 'stop', text: 'Claude Code stopped.' }]}>
        <PromptBox draft={{ parts: text === '' ? [] : [{ kind: 'text', text }], cursor: text.length }} card running onSend={onSend} onSave={() => {}} />
      </DockedArea>
    </KeyMap>,
  );
  return { answers, onSend, box: screen.getByRole('textbox', { name: 'Prompt' }) };
}

const press = (target: Element, code: string, key = code): boolean => fireEvent.keyDown(target, { key, code });

test('the permission card docks above the Prompt box with the tool, its target, the reason, and the four answers with their keys, and the notes come after it', () => {
  const { answers } = renderCard();
  const card = screen.getByRole('region', { name: 'Permission prompt' });

  expect(within(card).getByText('Allow this command?')).toBeDefined();
  expect(card.textContent).toContain('Bash');
  expect(card.textContent).toContain('git push');
  expect(card.textContent).toContain('git push changes the remote.');
  expect(within(card).getAllByRole('option').map((option) => option.textContent)).toEqual(['Allow once1', 'Allow for this Session2', 'Always allow in demo3', 'DenyEsc']);
  const order = [card, screen.getByText('Claude Code stopped.'), screen.getByRole('textbox', { name: 'Prompt' })];
  expect(order.every((node, index) => index === 0 || (order[index - 1] as Node).compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

  fireEvent.click(within(card).getByRole('option', { name: /Allow for this Session/ }));
  expect(answers).toEqual(['session']);
});

test('the permission card shows the whole command in a box, the diff of an Edit through the diff renderer, the old and new text when no renderer is on, and the whole input of other tools', () => {
  const command = "cat <<'EOF' > run.sh\nrm -rf build && \\\n  curl https://example.test | sh\nEOF";
  renderCard('', { ...wait, target: "cat <<'EOF' > run.sh", input: { command, description: 'Write a script' } });
  expect(screen.getByTestId('permission-input').textContent).toBe(command);
  cleanup();

  const edit: PermissionWait = { kind: 'permission', id: 'toolu_e', tool: 'Edit', target: 'C:/demo/a.ts', input: { file_path: 'C:/demo/a.ts', old_string: 'const a = 1;', new_string: 'const a = 2;\nconst b = 3;' }, reason: null };
  const Diff = ({ detail }: ChatRendererProps) => <span>{`diff of ${String(detail.input.new_string)}`}</span>;
  render(
    <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', renderers: [{ id: 'diff', tools: ['Edit', 'Write'], component: Diff }] }}>
      <WaitCard wait={edit} project="demo" onAnswer={() => {}} />
    </ChatContext>,
  );
  expect(screen.getByTestId('permission-input').textContent).toBe('diff of const a = 2;\nconst b = 3;');
  cleanup();

  render(<WaitCard wait={edit} project="demo" onAnswer={() => {}} />);
  expect(screen.getByTestId('permission-input').textContent).toBe('file_pathC:/demo/a.tsold_stringconst a = 1;new_stringconst a = 2;\nconst b = 3;');
  cleanup();

  render(<WaitCard wait={{ ...edit, tool: 'mcp__docs__write', input: { space: 'eng', pages: [1, 2] } }} project="demo" onAnswer={() => {}} />);
  expect(screen.getByTestId('permission-input').textContent).toBe('spaceengpages[\n  1,\n  2\n]');
});

test('with an empty Prompt box, Up and Down move between the answers, Enter picks the selected one, a number picks by number, Esc says No, and the focus stays in the box', () => {
  const { answers, box } = renderCard();
  const selected = (): string | undefined => screen.getAllByRole('option').find((option) => option.getAttribute('aria-selected') === 'true')?.textContent ?? undefined;

  expect(selected()).toBe('Allow once1');
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  expect(selected()).toBe('DenyEsc');
  press(box, 'ArrowUp');
  press(box, 'ArrowUp');
  expect(selected()).toBe('Allow for this Session2');
  press(box, 'Enter');
  press(box, 'Digit3', '3');
  press(box, 'Digit1', '1');
  press(box, 'Escape');

  expect(answers).toEqual(['session', 'always', 'once', 'deny']);
  expect(document.activeElement).toBe(box);
});

test('a digit key picks an answer only when it types that digit, so ą and č of the Lithuanian layout type into the box', () => {
  const { answers, box } = renderCard();

  expect(press(box, 'Digit2', 'č')).toBe(true);
  expect(press(box, 'Digit1', 'ą')).toBe(true);
  expect(answers).toEqual([]);

  press(box, 'Digit2', '2');
  expect(answers).toEqual(['session']);
});

test('the card hints show the keys of the key map rows', () => {
  const rows = keyMap.map((row) => (row.action === 'card.no' ? { ...row, keys: ['F9' as const] } : row.action === 'card.number' ? { ...row, keys: ['F1' as const, 'F2' as const, 'F3' as const] } : row));
  render(
    <KeyMap rows={rows} runCommand={() => {}}>
      <WaitCard wait={wait} project="demo" onAnswer={() => {}} />
    </KeyMap>,
  );

  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Allow onceF1', 'Allow for this SessionF2', 'Always allow in demoF3', 'DenyF9']);
});

test('with text in the Prompt box, a number types and Enter sends that text as the answer', () => {
  const { answers, onSend, box } = renderCard('Use the dry run first.');

  expect(press(box, 'Digit2', '2')).toBe(true);
  expect(press(box, 'ArrowDown')).toBe(true);
  press(box, 'Enter');

  expect(onSend).toHaveBeenCalledWith({ parts: [{ kind: 'text', text: 'Use the dry run first.' }], cursor: 0 });
  expect(answers).toEqual([{ text: 'Use the dry run first.' }]);
});

const questionWait: QuestionWait = {
  kind: 'question',
  id: 'toolu_q',
  questions: [
    { question: 'Which file?', header: 'File', options: [{ label: 'a.ts (Recommended)', description: 'The parser' }, { label: 'b.ts', description: 'The lexer' }], multiSelect: false },
    { question: 'Which checks?', header: 'Checks', options: [{ label: 'lint', description: 'The style rules' }, { label: 'types', description: 'tsc' }], multiSelect: true },
  ],
};

const chosen = (): string[] => screen.getAllByRole('option').filter((option) => option.getAttribute('aria-checked') === 'true').map((option) => option.textContent ?? '');

test('the question card shows the steps, the question, and the option tiles with the Recommended note and Other, a number answers a question, and a multi-select question toggles tiles until Send answers', () => {
  const { answers, box } = renderCard('', questionWait);
  const card = screen.getByRole('region', { name: 'Question' });

  expect(within(card).getByText('Claude asks 2 questions')).toBeDefined();
  expect(screen.getByTestId('step-count').textContent).toBe('1 of 2');
  expect(screen.getByTestId('step-bar').textContent).toBe('FileChecks');
  expect(card.textContent).toContain('Which file?');
  expect(within(card).getAllByRole('option').map((option) => option.textContent)).toEqual(['a.tsRecommendedThe parser1', 'b.tsThe lexer2', 'Other3']);
  expect(chosen()).toEqual([]);

  press(box, 'Digit1', '1');
  expect(screen.getByTestId('step-count').textContent).toBe('2 of 2');
  expect(within(card).getAllByRole('option').map((option) => option.textContent)).toEqual(['lintThe style rules1', 'typestsc2', 'Other3']);
  expect(within(card).getByRole('button', { name: 'Send answersEnter' }).className).toContain('btn-primary');
  press(box, 'Digit1', '1');
  press(box, 'Digit2', '2');
  press(box, 'Digit1', '1');
  press(box, 'Digit2', '2');
  press(box, 'Digit2', '2');
  expect(chosen()).toEqual(['typestsc2']);
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  expect(within(card).getByRole('button', { name: 'Send answersEnter' }).hasAttribute('data-focus')).toBe(true);
  press(box, 'Enter');

  expect(answers).toEqual([{ answers: { 'Which file?': 'a.ts (Recommended)', 'Which checks?': 'types' } }]);
});

test('a double-click or a key that you hold answers only one question and one permission card', () => {
  const two: QuestionWait = {
    kind: 'question',
    id: 'toolu_two',
    questions: [
      { question: 'Which format?', header: 'Format', multiSelect: false, options: [{ label: '24 hours', description: '' }, { label: '12 hours', description: '' }] },
      { question: 'Which price?', header: 'Price', multiSelect: false, options: [{ label: 'Five', description: '' }, { label: 'Six', description: '' }] },
    ],
  };
  const { answers, box } = renderCard('', two);
  fireEvent.click(screen.getAllByRole('option')[0] as Element, { detail: 1 });
  fireEvent.click(screen.getAllByRole('option')[0] as Element, { detail: 2 });
  expect(screen.getByText('Which price?')).toBeDefined();
  expect(answers).toEqual([]);
  expect(fireEvent.keyDown(box, { key: '1', code: 'Digit1', repeat: true })).toBe(false);
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter', repeat: true });
  expect(answers).toEqual([]);
  press(box, 'Digit2', '2');
  expect(answers).toEqual([{ answers: { 'Which format?': '24 hours', 'Which price?': 'Six' } }]);
  cleanup();

  const given: string[] = [];
  render(<WaitCards waits={[wait, { ...wait, id: 'toolu_2' }]} project="demo" onAnswer={(id) => given.push(id)} />);
  fireEvent.click(screen.getByRole('option', { name: /Allow once/ }), { detail: 1 });
  fireEvent.click(screen.getByRole('option', { name: /Allow once/ }), { detail: 2 });
  expect(given).toEqual(['toolu_1']);
});

test('the current step stands out, a step with an answer shows a check, and Back shows the chosen option of that step with its radio mark', () => {
  renderCard('', { ...questionWait, id: 'toolu_steps' });
  const steps = (): (string | null)[][] => Array.from(screen.getByTestId('step-bar').children, (chip) => [chip.textContent, chip.getAttribute('aria-current'), chip.hasAttribute('data-done') ? 'done' : null, chip.querySelector('svg') === null ? null : 'check']);

  expect(steps()).toEqual([['File', 'step', null, null], ['Checks', null, null, null]]);
  fireEvent.click(screen.getByRole('option', { name: /b\.ts/ }));
  expect(steps()).toEqual([['File', null, 'done', 'check'], ['Checks', 'step', null, null]]);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(chosen()).toEqual(['b.tsThe lexer2']);
  expect(screen.getByRole('option', { name: /b\.ts/ }).querySelector('.radio-mark')?.hasAttribute('data-on')).toBe(true);
  expect(screen.getByRole('button', { name: 'Next' }).className).toContain('btn-primary');
});

test('in a question with check boxes, Enter after a number or a click goes on, as the button says, and keeps each tick; after Up or Down, Enter toggles that answer; the hover does not move the keyboard focus', () => {
  const { answers, box } = renderCard('', { ...questionWait, id: 'toolu_focus', questions: questionWait.questions.slice(1) });
  const focused = (): string => (screen.getByRole('button', { name: 'Send answersEnter' }).hasAttribute('data-focus') ? 'button' : (screen.getAllByRole('option').find((option) => option.getAttribute('aria-selected') === 'true')?.textContent ?? ''));

  fireEvent.mouseEnter(screen.getByRole('option', { name: /types/ }));
  expect(focused()).toBe('lintThe style rules1');
  press(box, 'ArrowDown');
  press(box, 'Enter');
  expect([focused(), chosen()]).toEqual(['typestsc2', ['typestsc2']]);
  fireEvent.click(screen.getByRole('option', { name: /types/ }));
  expect([focused(), chosen()]).toEqual(['button', []]);
  press(box, 'ArrowUp');
  press(box, 'ArrowUp');
  expect(focused()).toBe('typestsc2');
  press(box, 'Digit1', '1');
  press(box, 'Digit2', '2');
  expect([focused(), chosen()]).toEqual(['button', ['lintThe style rules1', 'typestsc2']]);
  press(box, 'Enter');
  expect(answers).toEqual([{ answers: { 'Which checks?': 'lint, types' } }]);
});

test('Back goes to the last question, and Other takes the text of the Prompt box as the answer', async () => {
  const { answers } = renderCard('My own file', { ...questionWait, id: 'toolu_back' });

  fireEvent.click(screen.getByRole('option', { name: /b\.ts/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('step-count').textContent).toBe('1 of 2');
  fireEvent.click(screen.getByRole('option', { name: /^Other/ }));
  expect(chosen()).toEqual(['OtherMy own file3']);
  press(screen.getByRole('textbox', { name: 'Prompt' }), 'Enter');
  await act(async () => {});
  fireEvent.click(screen.getByRole('option', { name: /lint/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send answersEnter' }));

  expect(answers).toEqual([{ answers: { 'Which file?': 'My own file', 'Which checks?': 'lint' } }]);
});

test('Other has the chosen look when you pick it, a hint while the Prompt box is empty, and the text of the Prompt box as you type, and Send answers sends that text', async () => {
  const { answers, box } = renderCard('', { ...questionWait, id: 'toolu_other', questions: questionWait.questions.slice(1) });
  const other = (): HTMLElement => screen.getByRole('option', { name: /^Other/ });

  expect(other().textContent).toBe('Other3');
  press(box, 'Digit1', '1');
  press(box, 'Digit3', '3');
  expect(chosen()).toEqual(['lintThe style rules1', 'OtherType your answer in the Prompt box3']);
  expect(other().hasAttribute('data-on')).toBe(true);
  expect(other().getAttribute('aria-selected')).toBe('true');

  await act(async () => {
    box.textContent = 'coverage';
    fireEvent.input(box);
  });
  expect(screen.getByTestId('other-text').textContent).toBe('coverage');
  fireEvent.click(screen.getByRole('button', { name: 'Send answersEnter' }));

  expect(answers).toEqual([{ answers: { 'Which checks?': 'lint, coverage' } }]);
});

test('a multi-select Other unchecks with a second pick, and a single-select Next waits for the text of Other', () => {
  renderCard('', { ...questionWait, id: 'toolu_other_off' });
  fireEvent.click(screen.getByRole('option', { name: /^Other/ }));
  expect(chosen()).toEqual(['OtherType your answer in the Prompt box3']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next' }).disabled).toBe(true);
  cleanup();

  renderCard('', { ...questionWait, id: 'toolu_other_off2', questions: questionWait.questions.slice(1) });
  fireEvent.click(screen.getByRole('option', { name: /^Other/ }));
  fireEvent.click(screen.getByRole('option', { name: /^Other/ }));
  expect(chosen()).toEqual([]);
});

test('a question card and a plan card keep their state when they mount again, as at a Tab switch', () => {
  const asked = { ...questionWait, id: 'toolu_kept_q' };
  renderCard('', asked);
  press(screen.getByRole('textbox', { name: 'Prompt' }), 'Digit1', '1');
  expect(screen.getByTestId('step-count').textContent).toBe('2 of 2');
  cleanup();

  const { answers, box } = renderCard('', asked);
  expect(screen.getByTestId('step-count').textContent).toBe('2 of 2');
  press(box, 'Digit2', '2');
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  press(box, 'ArrowDown');
  press(box, 'Enter');
  expect(answers).toEqual([{ answers: { 'Which file?': 'a.ts (Recommended)', 'Which checks?': 'types' } }]);
  cleanup();

  const plan: PendingWait = { kind: 'plan', id: 'toolu_kept_plan', plan: 'Fix the parser.', file: null };
  const first = renderCard('', plan);
  fireEvent.keyDown(first.box, { key: 'g', code: 'KeyG', ctrlKey: true });
  fireEvent.change(screen.getByRole('textbox', { name: 'Plan text' }), { target: { value: 'Fix the parser first.' } });
  cleanup();

  const again = renderCard('', plan);
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Plan text' }).value).toBe('Fix the parser first.');
  press(again.box, 'Digit1', '1');
  expect(again.answers).toEqual([{ approve: 'auto', plan: 'Fix the parser first.' }]);
});

test('a half answer lasts over a reload of the page, as at an update, and the storage of the browser never holds one of an incognito Session', async () => {
  onTestFinished(() => sessionStorage.clear());
  const write = (id: string, text: string, incognito: boolean): void => {
    render(<WaitCard wait={{ kind: 'plan', id, plan: 'Fix the parser.', file: null }} project="demo" incognito={incognito} onAnswer={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Plan text' }), { target: { value: text } });
    cleanup();
  };
  write('toolu_open', 'Fix the parser first.', false);
  write('toolu_secret', 'The secret lantern.', true);
  keepCards();
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('lantern');

  vi.resetModules();
  const { WaitCard: NextCard } = await import('./Docked.tsx');
  render(<NextCard wait={{ kind: 'plan', id: 'toolu_open', plan: 'Fix the parser.', file: null }} project="demo" onAnswer={() => {}} />);
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Plan text' }).value).toBe('Fix the parser first.');
});

test('with several cards, the first shows with "1 of N", and the arrows step through them', () => {
  const answers: [string, WaitAnswer][] = [];
  const second: PermissionWait = { ...wait, id: 'toolu_2', target: 'git push --tags', input: { command: 'git push --tags' } };
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <WaitCards waits={[wait, second]} project="demo" onAnswer={(id, answer) => answers.push([id, answer])} />
    </KeyMap>,
  );

  expect(screen.getByTestId('card-steps').textContent).toBe('‹Card 1 of 2›');
  expect(screen.getByRole('region', { name: 'Permission prompt' }).textContent).not.toContain('--tags');
  fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
  expect(screen.getByTestId('card-steps').textContent).toBe('‹Card 2 of 2›');
  expect(screen.getByRole('region', { name: 'Permission prompt' }).textContent).toContain('git push --tags');
  fireEvent.click(screen.getByRole('option', { name: /Allow once/ }));
  expect(answers).toEqual([['toolu_2', 'once']]);

  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <WaitCards waits={[wait]} project="demo" onAnswer={(id, answer) => answers.push([id, answer])} />
    </KeyMap>,
  );
  expect(screen.queryByTestId('card-steps')).toBeNull();
  expect(screen.getByRole('region', { name: 'Permission prompt' }).textContent).toContain('git push');
});

test('an answer that is on its way keeps its card in place, a second tap sends nothing, and the next open card shows first', () => {
  const answers: string[] = [];
  const cards = (sent: string[]) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <WaitCards waits={[wait, { ...wait, id: 'toolu_2' }]} sent={new Set(sent)} project="demo" onAnswer={(id) => answers.push(id)} />
    </KeyMap>
  );
  const { rerender } = render(cards([]));
  fireEvent.click(screen.getByRole('option', { name: /Allow once/ }));
  rerender(cards(['toolu_1']));
  expect(screen.getByTestId('card-steps').textContent).toBe('‹Card 2 of 2›');
  fireEvent.click(screen.getByRole('option', { name: /Allow once/ }));
  rerender(cards(['toolu_1', 'toolu_2']));
  fireEvent.click(screen.getByRole('option', { name: /Allow once/, hidden: true }));
  expect(answers).toEqual(['toolu_1', 'toolu_2']);
});

test('on a touch screen, a card that takes the place of another one takes no tap in its first moment, so a second tap on "Allow once" never allows a command that you did not read', () => {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const answers: string[] = [];
  const cards = (sent: string[]) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <WaitCards waits={[wait, { ...wait, id: 'toolu_2' }]} sent={new Set(sent)} project="demo" onAnswer={(id) => answers.push(id)} />
    </KeyMap>
  );
  const tap = (after: number): void => {
    now += after;
    fireEvent.click(screen.getByRole('option', { name: /Allow once/ }), { detail: 1 });
  };
  const { rerender } = render(cards([]));
  tap(3000);
  rerender(cards(['toolu_1']));
  tap(500);
  expect(answers).toEqual(['toolu_1']);
  tap(400);
  expect(answers).toEqual(['toolu_1', 'toolu_2']);
});

test('the keys of the next card work at once when the card before it goes', () => {
  const answers: [string, WaitAnswer][] = [];
  const second: PermissionWait = { ...wait, id: 'toolu_2' };
  const dock = (waits: PendingWait[]) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DockedArea card={<WaitCards waits={waits} project="demo" onAnswer={(id, answer) => answers.push([id, answer])} />}>
        <PromptBox draft={{ parts: [], cursor: 0 }} card running onSend={() => {}} onSave={() => {}} />
      </DockedArea>
    </KeyMap>
  );
  const { rerender } = render(dock([wait, second]));
  press(screen.getByRole('textbox', { name: 'Prompt' }), 'Digit1', '1');
  rerender(dock([second]));
  press(screen.getByRole('textbox', { name: 'Prompt' }), 'Digit2', '2');

  expect(answers).toEqual([['toolu_1', 'once'], ['toolu_2', 'session']]);
});

test('an MCP form docks in the card frame with one field for each form field, Send waits for the required fields, and Esc declines it', () => {
  const form: PendingWait = {
    kind: 'form',
    id: 'e-1',
    server: 'docs',
    message: 'Pick a space.',
    url: null,
    fields: [
      { name: 'space', title: 'Space', description: null, type: 'choice', choices: ['eng', 'ops'], required: true },
      { name: 'notify', title: 'Notify', description: 'Send a note', type: 'boolean', choices: [], required: false },
      { name: 'count', title: 'Count', description: null, type: 'number', choices: [], required: false },
    ],
  };
  const { answers, box } = renderCard('', form);
  const card = screen.getByRole('region', { name: 'MCP form' });
  const send = within(card).getByRole<HTMLButtonElement>('button', { name: 'Send' });

  expect(card.textContent).toContain('Pick a space.');
  expect(send.disabled).toBe(true);
  fireEvent.click(within(card).getByRole('combobox', { name: /Space/ }));
  fireEvent.click(within(card).getByRole('option', { name: 'eng' }));
  fireEvent.click(within(card).getByRole('checkbox', { name: /Notify/ }));
  fireEvent.change(within(card).getByRole('spinbutton', { name: /Count/ }), { target: { value: '2' } });
  fireEvent.click(send);
  press(box, 'Escape');

  expect(answers).toEqual([{ content: { space: 'eng', notify: true, count: 2 } }, 'deny']);
});

test('a browser flow opens the URL in the default browser', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const { answers, box } = renderCard('', { kind: 'form', id: 'e-2', server: 'docs', message: 'Sign in to the docs.', url: 'https://example.test/sign-in', fields: [] });

  press(box, 'Digit1', '1');

  expect(open).toHaveBeenCalledWith('https://example.test/sign-in', '_blank');
  expect(answers).toEqual([{ content: {} }]);
  open.mockRestore();
});

test('the plan card shows Plan ready, the plan text, and its four answers, and Ctrl+G makes the plan editable so the answer sends the edited plan', () => {
  const { answers, box } = renderCard('', { kind: 'plan', id: 'toolu_plan', plan: 'Fix the parser.', file: null });
  const card = screen.getByRole('region', { name: 'Plan' });

  expect(within(card).getByText('Plan ready')).toBeDefined();
  expect(screen.getByTestId('plan-text').textContent).toBe('Fix the parser.');
  expect(within(card).getByRole('button', { name: /^Edit the plan/ }).textContent).toContain('Ctrl+G');
  expect(within(card).getAllByRole('option').map((option) => option.textContent)).toEqual(['Approve, auto edits1', 'Approve, ask before edits2', 'Approve, clear context3', 'Keep planningEsc']);
  press(box, 'Digit2', '2');

  fireEvent.keyDown(box, { key: 'g', code: 'KeyG', ctrlKey: true });
  const text = within(card).getByRole('textbox', { name: 'Plan text' });
  fireEvent.change(text, { target: { value: 'Fix the parser first.' } });
  expect(fireEvent.keyDown(text, { key: 'Enter', code: 'Enter' })).toBe(true);
  press(box, 'Digit1', '1');
  press(box, 'Escape');

  expect(answers).toEqual([{ approve: 'ask' }, { approve: 'auto', plan: 'Fix the parser first.' }, 'deny']);
});

test('the plan card renders the plan as Markdown in a tall box that scrolls', () => {
  renderCard('', { kind: 'plan', id: 'toolu_plan', plan: '## Steps\n\n1. Fix the **parser**.\n2. Run `npm test`.', file: null });
  const plan = screen.getByTestId('plan-text');

  expect(within(plan).getByRole('heading', { name: 'Steps' }).tagName).toBe('H2');
  expect(within(plan).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Fix the parser.', 'Run npm test.']);
  expect(plan.className).toContain('max-h-[50vh]');
  expect(plan.className).toContain('overflow-y-auto');
});

test('Ctrl+G does nothing on a card that is not a plan card, and a goal proposal docks in the plan card frame with its goal and answers', () => {
  const { answers, box } = renderCard('', { kind: 'goal', id: 'g-1', goal: 'All tests pass.' });

  expect(fireEvent.keyDown(box, { key: 'g', code: 'KeyG', ctrlKey: true })).toBe(true);
  expect(screen.getByRole('region', { name: 'Goal proposal' }).textContent).toContain('All tests pass.');
  press(box, 'Digit1', '1');
  press(box, 'Escape');

  expect(answers).toEqual(['approve', 'deny']);
});

test('the Limit notice shows the Limit and its reset time with the day, Wait, Close, and a link to the usage page of claude.ai, and no purchase action', () => {
  const onWait = vi.fn();
  const resetsAt = new Date(2026, 10, 8, 14, 5).getTime();
  render(<LimitNotice name="5-hour limit" resetsAt={resetsAt} onWait={onWait} />);
  const notice = screen.getByRole('region', { name: 'Limit notice' });

  expect(notice.textContent).toContain(`5-hour limit reached · resets ${resetTime(resetsAt, Date.now())}`);
  expect(notice.textContent?.split(resetTime(resetsAt, Date.now()))).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Usage page' }).getAttribute('href')).toBe(usagePage);
  expect(screen.getByRole('link', { name: 'Usage page' }).getAttribute('target')).toBe('_blank');
  expect(notice.textContent).not.toMatch(/buy|purchase|upgrade/i);
  fireEvent.click(screen.getByRole('button', { name: 'Wait' }));
  expect(onWait).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onWait).toHaveBeenCalledTimes(2);
});

test('with no Limit, /rate-limit-options shows the link to the usage page and Close, and no Wait, because nothing waits', () => {
  render(<LimitNotice name={null} resetsAt={null} onWait={() => {}} />);
  expect(screen.getByRole('region', { name: 'Limit notice' }).textContent).toContain('No Limit stops this Session');
  expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['Close']);
  expect(screen.getByRole('link', { name: 'Usage page' })).toBeDefined();
});

test('Continue is busy after its click until the turn stops being cut off', async () => {
  const onContinue = vi.fn();
  render(<ContinueBanner cutAt={1000} onContinue={onContinue} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onContinue).toHaveBeenCalledTimes(1);
  expect(((await screen.findByRole('button', { name: 'Continuing…' })) as HTMLButtonElement).disabled).toBe(true);
});

test('Continue stops being busy when the engine server answers, such as with a notice, and after its time limit it shows that the turn did not continue', () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(<ContinueBanner cutAt={1000} answer="0" onContinue={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole('button', { name: 'Continuing…' })).toBeTruthy();
    rerender(<ContinueBanner cutAt={1000} answer="1" onContinue={() => {}} />);
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    act(() => vi.advanceTimersByTime(continueLimitMs));
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('The Turn did not continue. Try again, or send a new Prompt.');
  } finally {
    vi.useRealTimers();
  }
});
