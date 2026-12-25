import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { cdp, commands, page, userEvent } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import { draftText, type Draft, type FilePart } from '@harness/protocol/draft';
import { directives } from '@harness/protocol/directives';
import './index.css';
import { KeyMap } from './keys.tsx';
import { PromptBox, readDraft, type PromptBoxProps } from './PromptBox.tsx';
import { PromptRow, type RowMenu } from './PromptRow.tsx';

beforeEach(() => page.viewport(1280, 900));
afterEach(cleanup);

const longPaste = Array.from({ length: 42 }, (_, index) => `line ${index + 1}`).join('\n');

function renderBox(draft: Draft = { parts: [], cursor: 0 }) {
  const props: PromptBoxProps = { draft, onSend: vi.fn(), onSave: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props };
}

function paste(box: HTMLElement, text: string, html?: string): void {
  const data = new DataTransfer();
  data.setData('text/plain', text);
  if (html !== undefined) data.setData('text/html', html);
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}

const sent = (props: PromptBoxProps): Draft[] => vi.mocked(props.onSend).mock.calls.map(([draft]) => draft);

test('a long paste becomes a chip, Backspace deletes the whole chip, and the sent Draft has the full text as a paste part', async () => {
  const { box, props } = renderBox();

  await userEvent.keyboard('Look: ');
  paste(box, longPaste);
  await userEvent.keyboard(' and fix it.');

  expect(box.textContent).toBe('Look: Pasted text #1 · 42 lines and fix it.');

  await userEvent.keyboard('{Enter}');
  expect(sent(props)).toEqual([
    {
      parts: [
        { kind: 'text', text: 'Look: ' },
        { kind: 'paste', id: 1, text: longPaste },
        { kind: 'text', text: ' and fix it.' },
      ],
      cursor: 0,
    },
  ]);

  paste(box, longPaste);
  expect(box.textContent).toBe('Pasted text #1 · 42 lines');
  await userEvent.keyboard('{Backspace}');
  expect(box.textContent).toBe('');
});

test('Ctrl+V again with the same text, or a click, expands the chip in place', async () => {
  const { box } = renderBox();

  paste(box, longPaste);
  paste(box, longPaste);
  expect(box.textContent).toBe(longPaste);

  paste(box, `${longPaste}\nmore`);
  await userEvent.click(screen.getByText('Pasted text #1 · 43 lines'));
  expect(box.textContent).toBe(`${longPaste}${longPaste}\nmore`);
});

test('a copy or a cut of a selection with a paste chip puts the full text on the clipboard, so a paste brings the text back and not the chip label', async () => {
  const { box } = renderBox();
  const clip = (type: 'copy' | 'cut'): { prevented: boolean; text: string } => {
    const data = new DataTransfer();
    const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
    box.dispatchEvent(event);
    return { prevented: event.defaultPrevented, text: data.getData('text/plain') };
  };

  await userEvent.keyboard('Look: ');
  paste(box, longPaste);
  await userEvent.keyboard(' and fix it.{Control>}a{/Control}');
  expect(clip('copy')).toEqual({ prevented: true, text: `Look: ${longPaste} and fix it.` });
  expect(box.textContent).toBe('Look: Pasted text #1 · 42 lines and fix it.');

  expect(clip('cut')).toEqual({ prevented: true, text: `Look: ${longPaste} and fix it.` });
  await vi.waitFor(() => expect(box.textContent).toBe(''));
  paste(box, `Look: ${longPaste} and fix it.`);
  expect(box.textContent).toBe('Pasted text #1 · 42 lines');
  expect(readDraft(box).parts).toEqual([{ kind: 'paste', id: 1, text: `Look: ${longPaste} and fix it.` }]);
});

test('a paste of rich text puts plain text in the box, and a short paste stays text', () => {
  const { box } = renderBox();

  paste(box, 'Bold words', '<b>Bold</b> words');

  expect(box.textContent).toBe('Bold words');
  expect(box.querySelector('b')).toBeNull();
});

test('Shift+Enter, and \\ then Enter, add a line, and Enter sends', async () => {
  const { box, props } = renderBox();

  await userEvent.keyboard('one{Shift>}{Enter}{/Shift}two\\{Enter}three');
  expect(sent(props)).toEqual([]);
  expect(box.textContent).toBe('one\ntwo\nthree');

  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draft.parts)).toEqual([[{ kind: 'text', text: 'one\ntwo\nthree' }]]);
});

test('a line end that the box adds at the end of the text is one line in the Draft, and a paste that ends with a line end puts the caret on the new line', async () => {
  const { box, props } = renderBox();

  await userEvent.keyboard('one{Shift>}{Enter}{/Shift}');
  expect(readDraft(box).parts).toEqual([{ kind: 'text', text: 'one\n' }]);
  await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
  expect(readDraft(box).parts).toEqual([]);

  await userEvent.keyboard('a');
  paste(box, 'one\n');
  await userEvent.keyboard('b');
  expect(box.textContent).toBe('aone\nb');
  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['aone\nb']);
});

test('Tab with no menu open does nothing: the caret stays in the box', async () => {
  const { box } = renderBox();

  await userEvent.keyboard('abc{Tab}d');

  expect(document.activeElement).toBe(box);
  expect(box.textContent).toBe('abcd');
});

test('on Enter the box removes hidden characters and puts the clean Prompt back with a note, and a second Enter sends it', async () => {
  const { box, props } = renderBox({ parts: [{ kind: 'text', text: 'Fi\u200Bx th\uFEFFis' }], cursor: 9 });

  await userEvent.keyboard('{Enter}');
  expect(sent(props)).toEqual([]);
  expect(box.textContent).toBe('Fix this');
  expect(screen.getByText('Removed 2 hidden characters')).toBeDefined();

  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draft.parts)).toEqual([[{ kind: 'text', text: 'Fix this' }]]);
  expect(screen.queryByText('Removed 2 hidden characters')).toBeNull();
});

test('Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo, and Ctrl+C with no selection clears the box', async () => {
  const { box } = renderBox();

  await userEvent.keyboard('Hello');
  paste(box, longPaste);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('Hello');
  await userEvent.keyboard('{Control>}y{/Control}');
  expect(box.textContent).toBe('HelloPasted text #1 · 42 lines');
  await userEvent.keyboard('{Control>}z{/Control}{Control>}{Shift>}z{/Shift}{/Control}');
  expect(box.textContent).toBe('HelloPasted text #1 · 42 lines');

  await userEvent.keyboard('{Control>}c{/Control}');
  expect(box.textContent).toBe('');
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('HelloPasted text #1 · 42 lines');
});

test('a saved Draft comes back with its chip and its cursor', async () => {
  renderBox({ parts: [{ kind: 'text', text: 'ab' }, { kind: 'paste', id: 1, text: longPaste }, { kind: 'text', text: 'cd' }], cursor: 1 });

  await userEvent.keyboard('X');

  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('aXbPasted text #1 · 42 linescd');
});

const menuCommands = [
  { name: 'model', description: 'Open the model menu', argumentHint: '[name]', skill: false },
  { name: 'rate-limit-options', description: 'Show the Limit options', argumentHint: '', skill: false },
  { name: 'review-code', description: 'Review the code', argumentHint: '[file]', skill: true },
];

function renderMenuBox() {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), commands: menuCommands };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props };
}

const options = (): string[] => screen.queryAllByRole('option').map((option) => option.textContent ?? '');

test('/ at the start opens the slash menu, a command matches from the start of its name or of a word in it, Tab puts it in the box, and Enter runs it', async () => {
  const { box, props } = renderMenuBox();

  await userEvent.keyboard('/');
  expect(options()).toEqual(['/model[name]Open the model menu', '/rate-limit-optionsShow the Limit options', '/review-code[file]Review the code']);
  await userEvent.keyboard('lim');
  expect(options()).toEqual(['/rate-limit-optionsShow the Limit options']);
  await userEvent.keyboard('{Tab}');
  expect(box.textContent).toBe('/rate-limit-options ');
  expect(options()).toEqual([]);

  await userEvent.keyboard('{Control>}c{/Control}/mo{Enter}');
  expect(vi.mocked(props.onSend).mock.calls.map(([draft]) => draft.parts)).toEqual([[{ kind: 'text', text: '/model ' }]]);
});

test('in the middle of the text, / after a space completes skill names only, and Esc closes the menu', async () => {
  const { box, props } = renderMenuBox();

  await userEvent.keyboard('Use /r');
  expect(options()).toEqual(['/review-code[file]Review the code']);
  await userEvent.keyboard('{Enter}');
  expect(box.textContent).toBe('Use /review-code ');
  expect(props.onSend).not.toHaveBeenCalled();

  await userEvent.keyboard('/rev');
  expect(options()).toEqual(['/review-code[file]Review the code']);
  await userEvent.keyboard('{Escape}');
  expect(options()).toEqual([]);
});

const commandColored = (): string[] => [...(CSS.highlights.get('prompt-command') ?? [])].map((range) => range.toString());

test('a real command at the start and a real skill later in the Prompt get the command color, the color follows each edit, and an unknown name keeps the text color', async () => {
  const { box } = renderMenuBox();

  await userEvent.keyboard('/review-code{Escape} then /review-code');
  expect(commandColored()).toEqual(['/review-code', '/review-code']);
  await userEvent.keyboard('s');
  expect(commandColored()).toEqual(['/review-code']);
  await userEvent.keyboard('{Backspace}{Home}x');
  expect(box.textContent).toBe('x/review-code then /review-code');
  expect(commandColored()).toEqual(['/review-code']);
  await userEvent.keyboard('{Control>}a{/Control}/model{Escape}, /made-up and /model');
  expect(commandColored()).toEqual([]);
  cleanup();
  expect(CSS.highlights.has('prompt-command')).toBe(false);
});

const recalls = [
  { parts: [{ kind: 'text' as const, text: 'Third' }], sessionId: 's1', time: 3, unsent: false },
  { parts: [{ kind: 'text' as const, text: 'Two\nlines' }], sessionId: 's1', time: 2, unsent: true },
  { parts: [{ kind: 'text' as const, text: 'First' }], sessionId: 's1', time: 1, unsent: false },
];

function renderHistoryBox(draft: Draft) {
  const props: PromptBoxProps = { draft, onSend: vi.fn(), onSave: vi.fn(), onUnsent: vi.fn(), history: recalls };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props };
}

test('Up on the first line loads the older Prompt with the cursor at its end, lines move first, Down reverses each Up, and the Draft waits below the newest Prompt and comes back exactly', async () => {
  const { box } = renderHistoryBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 2 });

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Third');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Two\nlines');
  expect(screen.getByTestId('unsent-mark').textContent).toBe('unsent');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Two\nlines');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('First');
  await userEvent.keyboard('{ArrowDown}');
  expect(box.textContent).toBe('Two\nlines');
  await userEvent.keyboard('{ArrowDown}{ArrowDown}');
  expect(box.textContent).toBe('Third');
  await userEvent.keyboard('{ArrowDown}X');
  expect(box.textContent).toBe('MyX draft');
});

test('the first Up of a walk asks for the older Prompts, also before the list came, and the walk goes on into them when they come', async () => {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), onUnsent: vi.fn(), onOlder: vi.fn() };
  const boxWith = (history: PromptBoxProps['history']) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} history={history ?? null} />
    </KeyMap>
  );
  const { rerender } = render(boxWith(null));
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('');
  expect(props.onOlder).toHaveBeenCalledTimes(1);

  rerender(boxWith(recalls.slice(0, 1)));
  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  expect(box.textContent).toBe('Third');
  expect(props.onOlder).toHaveBeenCalledTimes(2);

  rerender(boxWith(recalls));
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Two\nlines');
  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  expect(box.textContent).toBe('First');
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
  expect(box.textContent).toBe('');
  expect(props.onOlder).toHaveBeenCalledTimes(2);
});

test('edits to a recalled Prompt stay until a send, a send of a recalled Prompt brings the Draft back, an edited Prompt that was not sent goes to the unsent drafts, and Ctrl+C on an edit keeps it as unsent', async () => {
  const { box, props } = renderHistoryBox({ parts: [{ kind: 'text', text: 'Waiting' }], cursor: 7 });

  await userEvent.keyboard('{ArrowUp}!{ArrowUp}{ArrowDown}');
  expect(box.textContent).toBe('Third!');
  await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{End} again{Enter}');
  expect(vi.mocked(props.onSend).mock.calls.map(([draft]) => draftText(draft.parts))).toEqual(['First again']);
  expect(box.textContent).toBe('Waiting');
  expect(vi.mocked(props.onUnsent as (draft: Draft) => void).mock.calls.map(([draft]) => draftText(draft.parts))).toEqual(['Waiting', 'Third!']);

  await userEvent.keyboard('{ArrowUp} edited{Control>}c{/Control}');
  expect(vi.mocked(props.onUnsent as (draft: Draft) => void).mock.calls.map(([draft]) => draftText(draft.parts)).at(-1)).toBe('Third! edited');
  expect(box.textContent).toBe('Waiting');
  await userEvent.keyboard('{Home}{ArrowUp}');
  expect(box.textContent).toBe('Third! edited');
  expect(screen.getByTestId('unsent-mark').textContent).toBe('unsent');
});

test('text typed over a recalled unsent Prompt stays through Down past the Draft and Up again, also when the list gets a new entry, and is the saved Draft that a new box shows', async () => {
  const closed = { parts: [{ kind: 'text' as const, text: 'Fix the build' }], sessionId: null, time: 5, unsent: true };
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), onUnsent: vi.fn(), history: [closed, ...recalls] };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const unsent = (): string[] => vi.mocked(props.onUnsent as (draft: Draft) => void).mock.calls.map(([draft]) => draftText(draft.parts));

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Fix the build');
  await userEvent.keyboard(' and the tests');
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
  expect(box.textContent).toBe('');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Fix the build and the tests');

  view.rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} history={[{ parts: [{ kind: 'text', text: 'Newer' }], sessionId: 's1', time: 9, unsent: false }, closed, ...recalls]} />
    </KeyMap>,
  );
  await userEvent.keyboard('{ArrowDown}{ArrowUp}{ArrowUp}');
  expect(box.textContent).toBe('Fix the build and the tests');
  expect(unsent()).toEqual([]);
  const saved = (): Draft => vi.mocked(props.onSave).mock.calls.at(-1)?.[0] ?? { parts: [], cursor: 0 };
  await vi.waitFor(() => expect(draftText(saved().parts)).toBe('Fix the build and the tests'));

  view.unmount();
  expect(unsent()).toEqual([]);
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} draft={saved()} />
    </KeyMap>,
  );
  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('Fix the build and the tests');
});

test('the first edit of a recalled Prompt sends the waiting Draft to the unsent drafts one time, and an edit that the box no longer shows goes to the unsent drafts when the box goes away', async () => {
  const { box, props } = renderHistoryBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 });
  const unsent = (): string[] => vi.mocked(props.onUnsent as (draft: Draft) => void).mock.calls.map(([draft]) => draftText(draft.parts));

  await userEvent.keyboard('{ArrowUp} more');
  expect(unsent()).toEqual(['My draft']);
  await userEvent.keyboard('{ArrowDown}');
  expect(box.textContent).toBe('My draft');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('My draft');
  await userEvent.keyboard('{ArrowUp}x');
  expect(box.textContent).toBe('Third morex');
  expect(unsent()).toEqual(['My draft']);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Two\nlines');
  cleanup();
  expect(unsent()).toEqual(['My draft', 'Third morex']);
});

test('in a Prompt that wraps, Up below its first visual line and Down above its last visual line move the cursor, and only the first and the last visual line go through the history', async () => {
  const long = Array.from({ length: 16 }, (_, index) => `word${index}`).join(' ');
  const props: PromptBoxProps = { draft: { parts: [{ kind: 'text', text: long }], cursor: long.length }, onSend: vi.fn(), onSave: vi.fn(), history: [{ parts: [{ kind: 'text', text: `${long} old` }], sessionId: 's1', time: 2, unsent: false }, ...recalls.slice(2)] };
  render(
    <div style={{ width: 260 }}>
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...props} />
      </KeyMap>
    </div>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  expect(box.getBoundingClientRect().height).toBeGreaterThan(60);

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(long);
  await userEvent.keyboard('{Control>}{Home}{/Control}{ArrowRight}{ArrowRight}{ArrowUp}');
  expect(box.textContent).toBe(`${long} old`);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(`${long} old`);
  await userEvent.keyboard('{Control>}{Home}{/Control}{ArrowDown}');
  expect(box.textContent).toBe(`${long} old`);
  await userEvent.keyboard('{Control>}{End}{/Control}{ArrowLeft}{ArrowLeft}{ArrowDown}');
  expect(box.textContent).toBe(long);
});

test('Up with the cursor at the start of the second visual line moves the cursor to the first line, and Down at the end of the first visual line moves it to the second line', async () => {
  const long = Array.from({ length: 16 }, (_, index) => `word${index}`).join(' ');
  const props: PromptBoxProps = { draft: { parts: [{ kind: 'text', text: long }], cursor: long.length }, onSend: vi.fn(), onSave: vi.fn(), history: recalls };
  render(
    <div style={{ width: 260 }}>
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...props} />
      </KeyMap>
    </div>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const cursor = (): number => {
    const range = document.getSelection()!.getRangeAt(0).cloneRange();
    range.setStart(box, 0);
    return range.toString().length;
  };

  await userEvent.keyboard('{Control>}{Home}{/Control}{ArrowDown}{Home}');
  const lineStart = cursor();
  expect(lineStart).toBeGreaterThan(0);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(long);
  expect(cursor()).toBe(0);

  await userEvent.keyboard('{End}{ArrowDown}');
  expect(box.textContent).toBe(long);
  expect(cursor()).toBeGreaterThan(lineStart);
});

const blankLines =
  "Here is the plan.\n\nThe report needs TWO SMALL CHANGES FROM YOU:\n1. Keep each table as close to the first draft of the report as possible (that is, before you added the new columns)\n2. Make sure that the totals row works like a real totals row. So each column that holds numbers gets a sum at the end of it\n\nThat's it, two changes. The first draft took more than 10 rounds (if we count the other reports), and the next draft must not take as long as that one did, so keep it small.";

test.each(['a Draft', 'a Draft with Windows line ends', 'a paste with Windows line ends'])('Up walks the cursor through each visual line of %s, empty lines and wrapped lines too, and Down walks it back, before the history takes the key', async (how) => {
  const given = how === 'a Draft' ? blankLines : blankLines.replaceAll('\n', '\r\n');
  const pasted = how.startsWith('a paste');
  const props: PromptBoxProps = { draft: pasted ? { parts: [], cursor: 0 } : { parts: [{ kind: 'text', text: given }], cursor: given.length }, onSend: vi.fn(), onSave: vi.fn(), history: recalls };
  render(
    <div style={{ width: 711, zoom: 0.9 }}>
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...props} />
      </KeyMap>
    </div>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const cursor = (): number => {
    const range = document.getSelection()!.getRangeAt(0).cloneRange();
    range.setStart(box, 0);
    return range.toString().length;
  };
  if (pasted) {
    box.focus();
    paste(box, given);
    await userEvent.click(box.querySelector('[data-paste]')!);
  }
  const all = document.createRange();
  all.selectNodeContents(box);
  const lines = Math.round(all.getBoundingClientRect().height / 0.9 / Number.parseFloat(getComputedStyle(box).lineHeight));
  expect(lines).toBeGreaterThanOrEqual(9);
  const that = blankLines.indexOf("That's it");

  await userEvent.keyboard('{Control>}{End}{/Control}');
  const seen: number[] = [cursor()];
  for (let step = 1; step < lines; step += 1) {
    await userEvent.keyboard('{ArrowUp}');
    expect(box.textContent).toBe(blankLines);
    expect(cursor()).toBeLessThan(seen.at(-1)!);
    seen.push(cursor());
  }
  expect(seen.at(-1)).toBeLessThanOrEqual(blankLines.indexOf('\n'));
  expect(seen).toContain(that - 1);

  const down: number[] = [cursor()];
  for (let step = 1; step < lines; step += 1) {
    await userEvent.keyboard('{ArrowDown}');
    expect(box.textContent).toBe(blankLines);
    expect(cursor()).toBeGreaterThan(down.at(-1)!);
    down.push(cursor());
  }
  expect(down.at(-1)).toBeGreaterThan(blankLines.lastIndexOf('\n'));

  const at = (offset: number): void => {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (left <= length) return document.getSelection()!.collapse(node, left);
      left -= length;
    }
  };
  at(that);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(blankLines);
  expect(cursor()).toBe(that - 1);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(blankLines);
  expect(cursor()).toBeLessThan(that - 1);

  at(that - 2);
  await userEvent.keyboard('{ArrowDown}');
  expect(cursor()).toBe(that - 1);
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe(blankLines);
  expect(cursor()).toBeLessThan(that - 1);
});

const searched = [
  { parts: [{ kind: 'text' as const, text: 'fix the build' }], sessionId: 's9', time: 6, unsent: false, scope: 'all' as const },
  { parts: [{ kind: 'text' as const, text: 'fix the tests' }], sessionId: 's2', time: 5, unsent: true, scope: 'project' as const },
  { parts: [{ kind: 'text' as const, text: 'write the docs' }], sessionId: 's1', time: 4, unsent: false, scope: 'session' as const },
  { parts: [{ kind: 'text' as const, text: 'fix the bug' }], sessionId: 's1', time: 3, unsent: false, scope: 'session' as const },
];

function renderSearchBox(draft: Draft, stash: PromptBoxProps['stash'] = null) {
  const props: PromptBoxProps = { draft, onSend: vi.fn(), onSave: vi.fn(), onUnsent: vi.fn(), onSearch: vi.fn(), onStash: vi.fn(), searchEntries: searched, stash };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const rerender = (next: Partial<PromptBoxProps>) =>
    view.rerender(
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...props} {...next} />
      </KeyMap>,
    );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props, rerender };
}

const searchRows = (): string[] => screen.getAllByRole('option').map((option) => (option.textContent ?? '').replace(/\d+w$/, ''));
const chosen = (): string => screen.getAllByRole('option').find((option) => option.getAttribute('aria-selected') === 'true')?.textContent?.replace(/\d+w$/, '') ?? '';
const pressed = (): string => screen.getAllByRole('button').find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent ?? '';

test('Ctrl+R opens the search list at all Projects with the Draft at the bottom, typing filters, Ctrl+S cycles the scope, Up and Down move, Esc closes, and Enter puts the Prompt in the box without a send', async () => {
  const { box, props } = renderSearchBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 });

  await userEvent.keyboard('{Control>}r{/Control}');
  expect(props.onSearch).toHaveBeenCalled();
  expect(pressed()).toBe('All Projects');
  expect(searchRows()).toEqual(['fix the bug', 'write the docs', 'fix the testsunsent', 'fix the build', 'DraftMy draft']);
  expect(chosen()).toBe('fix the build');

  await userEvent.keyboard('fix');
  expect(searchRows()).toEqual(['fix the bug', 'fix the testsunsent', 'fix the build', 'DraftMy draft']);
  await userEvent.keyboard('{Control>}s{/Control}');
  expect(pressed()).toBe('This Session');
  expect(searchRows()).toEqual(['fix the bug', 'DraftMy draft']);
  await userEvent.keyboard('{Control>}s{/Control}');
  expect(pressed()).toBe('This Project');
  expect(searchRows()).toEqual(['fix the bug', 'fix the testsunsent', 'DraftMy draft']);
  await userEvent.keyboard('{ArrowUp}');
  expect(chosen()).toBe('fix the bug');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryAllByRole('option')).toEqual([]);
  expect(box.textContent).toBe('My draft');

  await userEvent.keyboard('{Control>}r{/Control}');
  expect(pressed()).toBe('All Projects');
  await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{Enter}');
  expect(box.textContent).toBe('fix the tests');
  expect(screen.getByTestId('unsent-mark').textContent).toBe('unsent');
  expect(props.onSend).not.toHaveBeenCalled();
  await userEvent.keyboard('{ArrowDown}');
  expect(box.textContent).toBe('fix the build');
  await userEvent.keyboard('{ArrowDown}');
  expect(box.textContent).toBe('My draft');
});

test('Esc in the history search, or a pick of the Draft row, puts the caret back where it was', async () => {
  const { box } = renderSearchBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 });

  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{Control>}r{/Control}{Escape}X');
  expect(box.textContent).toBe('My draXft');

  await userEvent.keyboard('{Control>}r{/Control}zzzz{Enter}Y');
  expect(box.textContent).toBe('My draXYft');
});

test('Ctrl+S puts the Draft aside, an empty box takes it back with Ctrl+S or the Stashed chip, and a send that leaves the box empty brings the stash back', async () => {
  const { box, props, rerender } = renderSearchBox({ parts: [{ kind: 'text', text: 'Set aside' }], cursor: 9 });

  await userEvent.keyboard('{Control>}s{/Control}');
  expect(vi.mocked(props.onStash as (parts: unknown) => void).mock.calls).toEqual([[[{ kind: 'text', text: 'Set aside' }]]]);
  expect(box.textContent).toBe('');

  rerender({ stash: [{ kind: 'text', text: 'Set aside' }] });
  expect(screen.getByRole('button', { name: 'Stashed' })).toBeTruthy();
  await userEvent.keyboard('{Control>}s{/Control}');
  expect(box.textContent).toBe('Set aside');
  expect(vi.mocked(props.onStash as (parts: unknown) => void).mock.calls.at(-1)).toEqual([null]);

  rerender({ stash: null });
  await userEvent.keyboard('{Control>}s{/Control}');
  rerender({ stash: [{ kind: 'text', text: 'Set aside' }] });
  await userEvent.click(screen.getByRole('button', { name: 'Stashed' }));
  expect(box.textContent).toBe('Set aside');

  await userEvent.keyboard('{Control>}a{/Control}Quick one{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['Quick one']);
  expect(box.textContent).toBe('Set aside');
});


const mentionItems = [
  { kind: 'folder', label: 'src/', insert: '@src/' },
  { kind: 'file', label: 'src/main.ts', insert: '@src/main.ts' },
  { kind: 'file', label: 'docs/my notes.md', insert: '@"docs/my notes.md"' },
  { kind: 'file', label: 'tools/build.ts', insert: '@tools/build.ts' },
];

function renderMentionBox(draft: Draft = { parts: [], cursor: 0 }) {
  const props: PromptBoxProps = { draft, onSend: vi.fn(), onSave: vi.fn(), mentions: mentionItems, onMentions: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props };
}

const mentionOptions = (): string[] => screen.queryAllByRole('option').map((option) => [...option.querySelectorAll('span')].map((part) => part.textContent).join(' in '));

test('@ opens a fuzzy list of files and folders, Tab puts the mention in the box as a pill, a line range stays on it, and the Prompt goes out with @path', async () => {
  const { box, props } = renderMentionBox();

  await userEvent.keyboard('Read @');
  expect(props.onMentions).toHaveBeenCalled();
  expect(mentionOptions()).toEqual(['src', 'main.ts in src', 'build.ts in tools', 'my notes.md in docs']);
  await userEvent.keyboard('mn');
  expect(mentionOptions()).toEqual(['main.ts in src', 'my notes.md in docs']);
  await userEvent.keyboard('{ArrowDown}{Tab}');
  expect(mentionOptions()).toEqual([]);
  expect(box.querySelector('[data-mention]')?.textContent).toBe('@"docs/my notes.md"');

  await userEvent.keyboard('and @main#L10-20');
  expect(mentionOptions()).toEqual(['main.ts in src']);
  await userEvent.keyboard('{Enter}');
  expect([...box.querySelectorAll('[data-mention]')].map((pill) => pill.textContent)).toEqual(['@"docs/my notes.md"', '@src/main.ts#L10-20']);
  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['Read @"docs/my notes.md" and @src/main.ts#L10-20 ']);
});

test('Tab in the value list takes the value and keeps the caret on the line of the command, also with text on the next line', async () => {
  const props: PromptBoxProps = { draft: { parts: [{ kind: 'text', text: '/harness:overseer\nFix the build' }], cursor: 17 }, onSend: vi.fn(), onSave: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} commands={[{ name: 'harness:overseer', description: '', argumentHint: '[subagent model] [minimum effort]', skill: true }]} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const options = (): string[] => screen.queryAllByRole('option').map((option) => option.textContent ?? '');

  await userEvent.keyboard(' ');
  expect(options()).toEqual(['opus', 'sonnet', 'haiku', 'fable']);
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(box);
  expect(options()).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  await userEvent.keyboard('{ArrowDown}{Tab}');
  expect(options()).toEqual([]);
  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['/harness:overseer opus medium \nFix the build']);
});

test('a menu stays with the word that opened it: it closes when the caret leaves the word, a caret move opens none, and an undo closes it', async () => {
  const props: PromptBoxProps = { draft: { parts: [{ kind: 'text', text: 'Fix the build\n' }], cursor: 14 }, onSend: vi.fn(), onSave: vi.fn(), commands: [{ name: 'team:lead', description: '', argumentHint: '[subagent model]', skill: true }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const list = (): HTMLElement | null => screen.queryByRole('listbox');

  await userEvent.keyboard('/team:lead ');
  expect(list()?.getAttribute('aria-label')).toBe('subagent model');
  await userEvent.keyboard('{ArrowLeft}');
  await expect.poll(list).toBeNull();
  await userEvent.keyboard('{ArrowRight}');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(list()).toBeNull();

  await userEvent.keyboard('s');
  expect(list()).not.toBeNull();
  document.getSelection()?.collapse(box.firstChild, 3);
  await expect.poll(list).toBeNull();
  await userEvent.keyboard('{Control>}{End}{/Control}{Backspace}{Backspace} ');
  expect(list()).not.toBeNull();
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(list()).toBeNull();
});

test('Enter sends when nobody touched the open value list, and takes the value after an arrow key', async () => {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), commands: [{ name: 'team:lead', description: '', argumentHint: '[subagent model]', skill: true }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );

  await userEvent.keyboard('/team:lead {Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['/team:lead ']);
  await userEvent.keyboard('/team:lead {ArrowDown}{Enter}{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['/team:lead ', '/team:lead sonnet ']);
});

test('Down in a long slash menu or @ list keeps the selected row in sight', async () => {
  const commands = Array.from({ length: 30 }, (_, index) => ({ name: `cmd${index}`, description: 'A command', argumentHint: '', skill: false }));
  const items = Array.from({ length: 30 }, (_, index) => ({ kind: 'file' as const, label: `file${index}.ts`, insert: `@file${index}.ts` }));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div style={{ paddingTop: '400px' }}>
        <PromptBox draft={{ parts: [], cursor: 0 }} onSend={vi.fn()} onSave={vi.fn()} commands={commands} mentions={items} onMentions={vi.fn()} />
      </div>
    </KeyMap>,
  );
  const inSight = (name: string): boolean => {
    const list = screen.getByRole('listbox', { name }).getBoundingClientRect();
    const row = screen.getByRole('listbox', { name }).querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    return row !== undefined && row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
  };

  await userEvent.keyboard('/');
  for (let index = 0; index < 25; index++) await userEvent.keyboard('{ArrowDown}');
  expect(inSight('Commands')).toBe(true);

  await userEvent.keyboard('{Control>}c{/Control}@file');
  for (let index = 0; index < 25; index++) await userEvent.keyboard('{ArrowDown}');
  expect(inSight('Files and folders')).toBe(true);
});

test('a recalled Prompt brings its pills back', async () => {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), mentions: mentionItems, history: [{ parts: [{ kind: 'text', text: 'Look at @src/main.ts#L3 now' }], sessionId: 's1', time: 1, unsent: false }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Look at @src/main.ts#L3 now');
  expect(box.querySelector('[data-mention]')?.textContent).toBe('@src/main.ts#L3');
});

const budgetLines = ['/overseer', '/weekly @40/@50', '/weekly-fable @60/@70', '/by 09:00', '/sub-min opus high', 'Fix the build in @src/main.ts and keep "/weekly @40/@50" as it is.'];
const budgetPrompt = budgetLines.join('\n');
const budgetCommands = [
  ...Object.entries(directives).map(([name, info]) => ({ name, description: info.description, argumentHint: info.argumentHint, skill: false, directive: true })),
  { name: 'plan', description: 'Fill in the plan', argumentHint: '', skill: false, template: budgetPrompt },
];
const argColored = (): string[] => [...(CSS.highlights.get('prompt-arg') ?? [])].map((range) => range.toString());
const look = (box: HTMLElement) => ({ text: box.textContent, pills: [...box.querySelectorAll('[data-mention]')].map((pill) => pill.textContent), commands: commandColored(), args: argColored() });
const budgetLook = { text: budgetPrompt, pills: ['@src/main.ts'], commands: ['/overseer', '/weekly', '/weekly-fable', '/by', '/sub-min'], args: ['@40/@50', '@60/@70', '09:00', 'opus', 'high'] };

function renderBudgetBox(extra: Partial<PromptBoxProps> = {}) {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), commands: budgetCommands, mentions: mentionItems, onMentions: vi.fn(), ...extra };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const again = (next: Partial<PromptBoxProps>): void =>
    view.rerender(
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox {...props} {...next} />
      </KeyMap>,
    );
  return { box: screen.getByRole('textbox', { name: 'Prompt' }), props, again };
}

test('typed directive lines and a typed mention look the same after Up into the history and Down back to the Draft: a budget value is no pill', async () => {
  const { box } = renderBudgetBox({ history: [{ parts: [{ kind: 'text', text: 'Older' }], sessionId: 's1', time: 1, unsent: false }] });

  await userEvent.keyboard(budgetLines.join('{Shift>}{Enter}{/Shift}'));
  const typed = look(box);
  for (let press = 0; press < 20 && box.textContent !== 'Older'; press++) await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Older');
  await userEvent.keyboard('{ArrowDown}');
  expect(look(box)).toEqual(typed);
  expect(typed).toEqual(budgetLook);
});

test('pasted, recalled, saved, and template text look the same as typed text', async () => {
  const pasted = renderBudgetBox();
  paste(pasted.box, budgetLines.slice(0, 3).join('\n'));
  paste(pasted.box, `\n${budgetLines.slice(3, 5).join('\n')}`);
  paste(pasted.box, `\n${budgetLines[5]}`);
  expect(look(pasted.box)).toEqual(budgetLook);
  cleanup();

  const recalled = renderBudgetBox({ history: [{ parts: [{ kind: 'text', text: budgetPrompt }], sessionId: 's1', time: 1, unsent: false }] });
  await userEvent.keyboard('{ArrowUp}');
  expect(look(recalled.box)).toEqual(budgetLook);
  cleanup();

  const saved = renderBudgetBox({ draft: { parts: [{ kind: 'text', text: budgetPrompt }], cursor: 0 } });
  expect(look(saved.box)).toEqual(budgetLook);
  saved.again({ draft: { parts: [{ kind: 'text', text: 'Other Tab' }], cursor: 0 } });
  saved.again({ draft: { parts: [{ kind: 'text', text: budgetPrompt }], cursor: 0 } });
  expect(look(saved.box)).toEqual(budgetLook);
  cleanup();

  const template = renderBudgetBox();
  await userEvent.keyboard('/plan{Tab}');
  expect(look(template.box)).toEqual(budgetLook);
});

test('a pill needs a file or folder of the @ list or an absolute path: the box asks for the list, draws the pills when it comes, and keeps other @ words as text', async () => {
  const text = 'Read @src/main.ts#L3 @src @"docs/my notes.md" @C:/work/demo/notes.md @src/gone.ts @90 @60/@70 and @someone';
  const { box, props, again } = renderBudgetBox({ mentions: null, draft: { parts: [{ kind: 'text', text }], cursor: 0 } });
  const pills = (): string[] => [...box.querySelectorAll('[data-mention]')].map((pill) => pill.textContent ?? '');

  expect(pills()).toEqual(['@C:/work/demo/notes.md']);
  expect(props.onMentions).toHaveBeenCalledTimes(1);
  again({ mentions: mentionItems });
  expect(box.textContent).toBe(text);
  expect(pills()).toEqual(['@src/main.ts#L3', '@src', '@"docs/my notes.md"', '@C:/work/demo/notes.md']);
});

test('an @ mention after a paste chip keeps the chip, Esc closes the list, and the list asks for its items again at each new @', async () => {
  const { box, props } = renderMentionBox();

  await userEvent.keyboard('Look: ');
  paste(box, longPaste);
  await userEvent.keyboard(' see @tool');
  expect(mentionOptions()).toEqual(['build.ts in tools']);
  await userEvent.keyboard('{Escape}');
  expect(mentionOptions()).toEqual([]);
  await userEvent.keyboard(' @tool');
  expect(props.onMentions).toHaveBeenCalledTimes(2);
  await userEvent.keyboard('{Tab}{Enter}');
  expect(sent(props)).toEqual([{ parts: [{ kind: 'text', text: 'Look: ' }, { kind: 'paste', id: 1, text: longPaste }, { kind: 'text', text: ' see @tool @tools/build.ts ' }], cursor: 0 }]);
});

const softKeyboard = (method: 'imeSetComposition' | 'insertText', params: object): Promise<unknown> =>
  (cdp() as unknown as { send(method: string, params: object): Promise<unknown> }).send(`Input.${method}`, params);

test('a soft keyboard that composes a word types each letter one time: a pill and the shell mark come only when the word is done', async () => {
  const { box, props } = renderBox();
  const word = async (text: string): Promise<void> => {
    for (let end = 1; end <= text.length; end++) await softKeyboard('imeSetComposition', { text: text.slice(0, end), selectionStart: end, selectionEnd: end });
    await softKeyboard('insertText', { text });
  };

  await userEvent.click(box);
  await word('Read');
  await word(' ');
  await word('@C:\\work\\demo\\clock.ts');
  await expect.poll(() => box.querySelectorAll('[data-mention]').length).toBe(1);
  expect(box.textContent).toBe('Read @C:\\work\\demo\\clock.ts');
  await word(' ');
  await word('now');
  await userEvent.keyboard('{Enter}');

  await word('!npm');
  expect((await screen.findByTestId('shell-label')).textContent).toBe('!');
  expect(box.textContent).toBe('npm');
  await word(' ');
  await word('test');
  await userEvent.keyboard('{Enter}');
  expect(sent(props).map(((draft) => draftText(draft.parts)))).toEqual(['Read @C:\\work\\demo\\clock.ts now', '!npm test']);
});

test('a long text that a soft keyboard gives at once, such as from its clipboard, becomes a chip as a paste does, and a short one stays text', async () => {
  const { box, props } = renderBox();

  await userEvent.click(box);
  await softKeyboard('insertText', { text: 'Look: ' });
  await softKeyboard('insertText', { text: longPaste });
  expect(box.textContent).toBe('Look: Pasted text #1 · 42 lines');
  await softKeyboard('insertText', { text: ' now' });
  await userEvent.keyboard('{Enter}');
  expect(sent(props).map((draft) => draft.parts.map((part) => part.kind))).toEqual([['text', 'paste', 'text']]);
  expect(draftText((sent(props)[0] as Draft).parts)).toBe(`Look: ${longPaste} now`);
});

test('the Undo of a soft keyboard or of a menu takes back the last edit of the box, and Redo brings it back', async () => {
  const { box } = renderBox();

  await userEvent.click(box);
  await userEvent.keyboard('Fix ');
  paste(box, 'the build');
  expect(box.textContent).toBe('Fix the build');
  const ask = (inputType: string): boolean => box.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
  expect(ask('historyUndo')).toBe(false);
  expect(box.textContent).toBe('Fix ');
  expect(ask('historyRedo')).toBe(false);
  expect(box.textContent).toBe('Fix the build');
});

test('a delete that a soft keyboard asks for removes a selection with a chip, and a selection that ends inside the label of a chip takes the whole chip', async () => {
  const { box } = renderBox();
  const ask = (): boolean => box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));

  await userEvent.click(box);
  paste(box, longPaste);
  await userEvent.keyboard(' now');
  document.getSelection()?.selectAllChildren(box);
  expect(ask()).toBe(false);
  expect(box.textContent).toBe('');

  await userEvent.keyboard('Look ');
  paste(box, longPaste);
  const label = box.querySelector('[data-paste]')?.firstChild as Text;
  document.getSelection()?.setBaseAndExtent(label, label.length - 1, box, box.childNodes.length);
  expect(ask()).toBe(false);
  expect(box.textContent).toBe('Look ');
  await userEvent.keyboard('here');
  expect(box.textContent).toBe('Look here');
  document.getSelection()?.setBaseAndExtent(box.firstChild as Node, 0, box.firstChild as Node, 4);
  expect(ask()).toBe(true);
});

test('! in an empty box sets shell mode with the ! label, Enter sends the command with its !, Backspace on the empty box ends shell mode, and a recalled ! command comes back in shell mode', async () => {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), history: [{ parts: [{ kind: 'text', text: '!ls -la' }], sessionId: 's1', time: 1, unsent: false }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  await userEvent.keyboard('!');
  expect(screen.getByTestId('shell-label').textContent).toBe('!');
  expect(box.textContent).toBe('');
  await userEvent.keyboard('{Backspace}');
  expect(screen.queryByTestId('shell-label')).toBeNull();

  await userEvent.keyboard('!echo hi{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['!echo hi']);
  expect(screen.queryByTestId('shell-label')).toBeNull();

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('ls -la');
  expect(screen.getByTestId('shell-label')).toBeDefined();
});

test('a paste that starts with ! into an empty box, or a ! typed in front of the text, shows shell mode, because the Prompt goes out as a shell command', async () => {
  const { box, props } = renderBox();

  paste(box, '!git status');
  await vi.waitFor(() => expect(screen.getByTestId('shell-label').textContent).toBe('!'));
  expect(box.textContent).toBe('git status');
  await userEvent.keyboard(' -s{Enter}');
  expect(sent(props).map((draft) => draftText(draft.parts))).toEqual(['!git status -s']);

  await userEvent.keyboard('{Backspace}');
  expect(screen.queryByTestId('shell-label')).toBeNull();
  await userEvent.keyboard('pwd{Home}!');
  expect(screen.getByTestId('shell-label').textContent).toBe('!');
  expect(box.textContent).toBe('pwd');
  await userEvent.keyboard('X');
  expect(box.textContent).toBe('Xpwd');
});

test('a pasted image and a dropped file show above the text as a numbered thumbnail and a chip, × takes a file out, the Draft sends them as file parts, and a recalled Prompt brings them back', async () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:\data\attachments\s1\ab-shot.png', size: 2048, mime: 'image/png' };
  const pdf = { kind: 'file' as const, text: '' as const, name: 'spec.pdf', path: 'C:\data\attachments\s1\cd-spec.pdf', size: 3, mime: 'application/pdf' };
  const onAttach = vi.fn(async (files: File[]) => files.map((file) => (file.type === 'image/png' ? image : pdf)));
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), onAttach, history: [{ parts: [{ kind: 'text', text: 'Old' }, image], sessionId: 's1', time: 1, unsent: false }] };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  const pasted = new DataTransfer();
  pasted.items.add(new File(['png'], 'shot.png', { type: 'image/png' }));
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
  const dropped = new DataTransfer();
  dropped.items.add(new File(['pdf'], 'spec.pdf', { type: 'application/pdf' }));
  box.dispatchEvent(new DragEvent('drop', { dataTransfer: dropped, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(screen.getAllByTestId('file-chip')).toHaveLength(1));
  expect(screen.getByTestId('file-thumb').textContent).toBe('1');
  expect(screen.getByTestId('file-chip').textContent).toContain('spec.pdf');
  expect(box.textContent).toBe('');

  await userEvent.keyboard('Read these');
  screen.getByRole('button', { name: 'Take out spec.pdf' }).click();
  await vi.waitFor(() => expect(screen.queryByTestId('file-chip')).toBeNull());
  await userEvent.keyboard('{Enter}');
  expect(sent(props)).toEqual([{ parts: [{ kind: 'text', text: 'Read these' }, image], cursor: 0 }]);
  expect(screen.queryByTestId('file-strip')).toBeNull();

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Old');
  expect(screen.getAllByTestId('file-thumb')).toHaveLength(1);
});

test('in a box at its largest height with the caret at the end, the caret line stays in view after a paste that adds lines and after a strip shows above the text', async () => {
  const long = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of the Prompt`).join('\n');
  const file = { kind: 'file' as const, text: '' as const, name: 'a.pdf', path: 'C:\\work\\demo\\a.pdf', size: 3, mime: 'application/pdf' };
  const files = ['a.pdf', 'b.pdf', 'c.pdf'].map((name) => ({ ...file, name, path: `C:\\work\\demo\\${name}` }));
  let attached: (parts: (typeof file)[]) => void = () => {};
  const onAttach = vi.fn(() => new Promise<(typeof file)[]>((resolve) => (attached = resolve)));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox draft={{ parts: [{ kind: 'text', text: long }], cursor: long.length }} onSend={vi.fn()} onSave={vi.fn()} onAttach={onAttach} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  await vi.waitFor(() => expect(box.scrollHeight).toBeGreaterThan(box.clientHeight + 100));
  box.scrollTop = box.scrollHeight;
  const caretInView = (): boolean => {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    while (walker.nextNode()) if ((walker.currentNode as Text).length > 0) last = walker.currentNode as Text;
    const end = document.createRange();
    end.setStart(last!, last!.length - 1);
    end.setEnd(last!, last!.length);
    const caret = end.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    return caret.top >= frame.top && caret.bottom <= frame.bottom;
  };

  paste(box, '\nC:\\work\\demo\\one.png\nC:\\work\\demo\\two.png\nThe end');
  await new Promise(requestAnimationFrame);
  expect(caretInView()).toBe(true);

  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  const pasted = new DataTransfer();
  pasted.items.add(new File(['pdf'], 'shot.pdf', { type: 'application/pdf' }));
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
  attached(files);
  await vi.waitFor(() => expect(screen.getAllByTestId('file-chip')).toHaveLength(3));
  const shrunk = box.clientHeight;
  await vi.waitFor(() => expect(caretInView()).toBe(true));
  await vi.waitFor(() => expect(box.scrollTop).toBeGreaterThanOrEqual(box.scrollHeight - box.clientHeight - 1));
  expect(box.clientHeight).toBeLessThanOrEqual(shrunk);
});

test('Enter while a pasted file still attaches sends the text with the file when the file is there, and not when you type on or when the file fails', async () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:\\data\\attachments\\s1\\ab-shot.png', size: 2048, mime: 'image/png' };
  let attached: (files: FilePart[]) => void = () => {};
  const onAttach = vi.fn(() => new Promise<FilePart[]>((resolve) => (attached = resolve)));
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), onAttach };
  const pasteFile = (): void => {
    const pasted = new DataTransfer();
    pasted.items.add(new File(['png'], 'shot.png', { type: 'image/png' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
  };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  await userEvent.keyboard('Look');
  pasteFile();
  await userEvent.keyboard('{Enter}');
  expect(sent(props)).toEqual([]);
  expect(box.textContent).toBe('Look');
  attached([image]);
  await vi.waitFor(() => expect(sent(props)).toEqual([{ parts: [{ kind: 'text', text: 'Look' }, image], cursor: 0 }]));
  expect(box.textContent).toBe('');

  pasteFile();
  await userEvent.keyboard('{Enter}');
  attached([image]);
  await vi.waitFor(() => expect(sent(props)).toHaveLength(2));
  expect(sent(props)[1]).toEqual({ parts: [image], cursor: 0 });

  await userEvent.keyboard('And');
  pasteFile();
  await userEvent.keyboard('{Enter} this');
  attached([image]);
  await vi.waitFor(() => expect(screen.getAllByTestId('file-thumb')).toHaveLength(1));
  expect([box.textContent, sent(props).length]).toEqual(['And this', 2]);

  pasteFile();
  await userEvent.keyboard('{Enter}');
  attached([]);
  await vi.waitFor(() => expect(screen.queryByText('Sends when the files are attached…')).toBeNull());
  expect([box.textContent, sent(props).length]).toEqual(['And this', 2]);
});

test('a paste from Word with text, HTML, and a picture inserts the text and attaches nothing, and a copied image alone attaches', async () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'image.png', path: 'C:\data\attachments\s1\ab-image.png', size: 3, mime: 'image/png' };
  const onAttach = vi.fn(async () => [image]);
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn(), onAttach };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  const word = new DataTransfer();
  word.setData('text/plain', 'Plain words');
  word.setData('text/html', '<p>Plain <b>words</b></p>');
  word.items.add(new File(['png'], 'image.png', { type: 'image/png' }));
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: word, bubbles: true, cancelable: true }));
  expect(box.textContent).toBe('Plain words');
  expect(onAttach).not.toHaveBeenCalled();

  const alone = new DataTransfer();
  alone.items.add(new File(['png'], 'image.png', { type: 'image/png' }));
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: alone, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(screen.getAllByTestId('file-thumb')).toHaveLength(1));
  expect(onAttach).toHaveBeenCalledTimes(1);
});

test('Alt+V pastes the images of the clipboard as files', async () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'pasted.png', path: 'C:\data\attachments\s1\ab-pasted.png', size: 3, mime: 'image/png' };
  const onAttach = vi.fn(async () => [image]);
  const read = vi.fn(async () => [{ types: ['text/plain', 'image/png'], getType: async () => new Blob(['png'], { type: 'image/png' }) }]);
  vi.spyOn(navigator.clipboard, 'read').mockImplementation(read as never);
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox draft={{ parts: [], cursor: 0 }} onSend={vi.fn()} onSave={vi.fn()} onAttach={onAttach} />
    </KeyMap>,
  );

  await userEvent.keyboard('{Alt>}v{/Alt}');

  await vi.waitFor(() => expect(screen.getAllByTestId('file-thumb')).toHaveLength(1));
  expect((onAttach.mock.calls[0] as unknown as [File[]])[0].map((file) => [file.name, file.type])).toEqual([['pasted.png', 'image/png']]);
  vi.restoreAllMocks();
});

declare module 'vitest/browser' {
  interface BrowserCommands {
    reduceMotion: (reduce: boolean) => Promise<void>;
    mouse: (steps: Array<{ kind: 'move' | 'down' | 'up'; x: number; y: number; steps?: number }>) => Promise<void>;
  }
}

test('the Prompt box has the neutral border and no glow with no caret in it, a brighter gray border while the caret is in it and it is empty, and with the caret and text in it the accent edge with a glow that gives one impulse and then breathes and a light that runs along the edge, and with reduced motion a static glow', async () => {
  const props: PromptBoxProps = { draft: { parts: [], cursor: 0 }, onSend: vi.fn(), onSave: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <button type="button">Elsewhere</button>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const frame = screen.getByTestId('prompt-box');
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  const look = () => ({
    border: getComputedStyle(frame).borderTopColor,
    edge: getComputedStyle(frame).backgroundImage.includes('linear-gradient(90deg'),
    glow: getComputedStyle(frame.querySelector('.prompt-glow') as Element).opacity,
    moving: document.getAnimations().flatMap((animation) => (animation instanceof CSSAnimation ? [animation.animationName] : [])).sort(),
  });
  const width = frame.getBoundingClientRect().width;

  screen.getByRole('button', { name: 'Elsewhere' }).focus();
  expect(look()).toEqual({ border: 'rgb(35, 35, 35)', edge: false, glow: '0', moving: [] });

  box.focus();
  await vi.waitFor(() => expect(look()).toEqual({ border: 'rgb(58, 58, 56)', edge: false, glow: '0', moving: [] }));
  await userEvent.keyboard('Hi');
  expect(look().moving).toContain('impulse');
  expect(document.getAnimations().filter((animation) => animation instanceof CSSAnimation).every((animation) => (animation.effect as KeyframeEffect).getKeyframes().every((frame) => Object.keys(frame).every((key) => ['offset', 'computedOffset', 'easing', 'composite', 'opacity', 'rotate'].includes(key))))).toBe(true);
  await vi.waitFor(() => expect(look()).toMatchObject({ border: 'rgba(0, 0, 0, 0)', edge: true, moving: ['prompt-breathe', 'prompt-sweep'] }), { timeout: 3000 });
  expect(frame.getBoundingClientRect().width).toBe(width);

  await commands.reduceMotion(true);
  try {
    expect(look()).toEqual({ border: 'rgba(0, 0, 0, 0)', edge: true, glow: '1', moving: [] });
  } finally {
    await commands.reduceMotion(false);
  }
});

test('shell mode keeps its accent border with no focus, and a read-only box shows no edge and no glow with the caret in it', async () => {
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <button type="button">Elsewhere</button>
      <PromptBox draft={{ parts: [{ kind: 'text', text: '!ls' }], cursor: 3 }} onSend={vi.fn()} onSave={vi.fn()} />
    </KeyMap>,
  );
  const frame = screen.getByTestId('prompt-box');
  screen.getByRole('button', { name: 'Elsewhere' }).focus();
  expect(getComputedStyle(frame).borderTopColor).toBe('rgb(245, 115, 59)');
  expect(document.getAnimations()).toEqual([]);
  screen.getByRole('textbox', { name: 'Prompt' }).focus();
  expect(getComputedStyle(frame).borderTopColor).toBe('rgb(245, 115, 59)');
  expect(document.getAnimations().flatMap((animation) => (animation instanceof CSSAnimation ? [animation.animationName] : [])).sort()).toEqual(['impulse', 'prompt-breathe', 'prompt-sweep']);

  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <button type="button">Elsewhere</button>
      <PromptBox draft={{ parts: [{ kind: 'text', text: 'Hi' }], cursor: 2 }} readOnly="Reconnecting" onSend={vi.fn()} onSave={vi.fn()} />
    </KeyMap>,
  );
  screen.getByRole('textbox', { name: 'Prompt' }).focus();
  expect(getComputedStyle(screen.getByTestId('prompt-box')).borderTopColor).toBe('rgb(44, 44, 44)');
  expect(document.getAnimations()).toEqual([]);
});

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test('Ctrl+Z puts the caret at the place of the undone edit, and Ctrl+Y at the end of the edit that comes back', async () => {
  const { box } = renderBox();

  await userEvent.keyboard('Hello world');
  await pause(700);
  await userEvent.keyboard('{Home}X');
  await pause(700);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('Hello world');
  expect(readDraft(box).cursor).toBe(0);
  await userEvent.keyboard('{Control>}y{/Control}');
  expect(box.textContent).toBe('XHello world');
  expect(readDraft(box).cursor).toBe(1);
  await userEvent.keyboard('{Control>}z{/Control}{End}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Backspace}');
  await pause(700);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('Hello world');
  expect(readDraft(box).cursor).toBe(6);
});

test('Up and a pick in the history search are undo steps: Ctrl+Z after an edit of a recalled Prompt shows the recalled Prompt, and one more Ctrl+Z brings back the Draft and ends the recall', async () => {
  const { box } = renderHistoryBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 });

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Third');
  await userEvent.keyboard(' edit');
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('Third');
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('My draft');
  expect(screen.queryByTestId('unsent-mark')).toBeNull();
  await userEvent.keyboard('{Control>}y{/Control}');
  expect(box.textContent).toBe('Third');
  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Two\nlines');
  expect(screen.getByTestId('unsent-mark')).toBeDefined();
  await userEvent.keyboard('{ArrowDown}{ArrowDown}');
  expect(box.textContent).toBe('My draft');
  cleanup();

  const search = renderSearchBox({ parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 });
  await userEvent.keyboard('{Control>}r{/Control}{Enter}');
  expect(search.box.textContent).toBe('fix the build');
  await userEvent.keyboard(' now');
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(search.box.textContent).toBe('fix the build');
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(search.box.textContent).toBe('My draft');
  expect(screen.queryByTestId('unsent-mark')).toBeNull();
});

test('Shift+Left and Shift+Right extend the selection over a paste chip', async () => {
  const { box } = renderBox();

  await userEvent.keyboard('ab');
  paste(box, longPaste);
  await userEvent.keyboard('cd{ArrowLeft}{ArrowLeft}{Shift>}{ArrowLeft}{/Shift}');
  expect(document.getSelection()?.toString()).toBe('Pasted text #1 · 42 lines');
  await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
  expect(document.getSelection()?.toString()).toBe('bPasted text #1 · 42 lines');

  await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}{Shift>}{ArrowRight}{/Shift}');
  expect(document.getSelection()?.toString()).toBe('Pasted text #1 · 42 lines');
  await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
  expect(document.getSelection()?.toString()).toBe('Pasted text #1 · 42 linesc');
});

test('a mouse drag of a selection with a paste chip moves the chip with its text to the drop place, and the drag carries the full text', async () => {
  const { box } = renderBox();
  const rect = (node: Node, from: number, to: number): DOMRect => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    return range.getBoundingClientRect();
  };
  let carried = '';
  const carry = (event: DragEvent): void => void (carried = event.dataTransfer?.getData('text/plain') ?? '');
  document.addEventListener('dragstart', carry);
  onTestFinished(() => document.removeEventListener('dragstart', carry));

  await userEvent.keyboard('ab');
  paste(box, longPaste);
  await userEvent.keyboard('cd efgh{Home}{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}');
  const from = rect(box.firstChild!, 1, 2);
  const tail = box.lastChild!;
  const to = rect(tail, tail.textContent!.length - 1, tail.textContent!.length);
  await commands.mouse([
    { kind: 'down', x: from.left + from.width / 2, y: from.top + from.height / 2 },
    { kind: 'move', x: from.left + 20, y: from.top + 5, steps: 5 },
    { kind: 'move', x: to.right + 2, y: to.top + to.height / 2, steps: 10 },
    { kind: 'up', x: to.right + 2, y: to.top + to.height / 2 },
  ]);

  await vi.waitFor(() => expect(readDraft(box).parts).toEqual([{ kind: 'text', text: 'ad efghb' }, { kind: 'paste', id: 1, text: longPaste }, { kind: 'text', text: 'c' }]));
  expect(carried).toBe(`b${longPaste}c`);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(readDraft(box).parts).toEqual([{ kind: 'text', text: 'ab' }, { kind: 'paste', id: 1, text: longPaste }, { kind: 'text', text: 'cd efgh' }]);
});

test('one undo takes back the whole drag of a word inside the box, so the word is never gone', async () => {
  const { box } = renderBox();
  await userEvent.keyboard('one two three');
  const { left, right, top, height } = ((range) => (range.selectNodeContents(box), range.getBoundingClientRect()))(document.createRange());
  await userEvent.keyboard('{Home}{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}');
  const y = top + height / 2;
  await commands.mouse([
    { kind: 'down', x: left + 10, y },
    { kind: 'move', x: left + 25, y, steps: 5 },
    { kind: 'move', x: right + 2, y, steps: 10 },
    { kind: 'up', x: right + 2, y },
  ]);

  await vi.waitFor(() => expect(box.textContent).toBe('two threeone '));
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(box.textContent).toBe('one two three');
  await userEvent.keyboard('{Control>}y{/Control}');
  expect(box.textContent).toBe('two threeone ');
});

test('a Draft that comes from the engine server while you browse the history, such as a Queue Edit, ends the browse, so Down does not put the old Draft back over it', async () => {
  const props: PromptBoxProps = { draft: { parts: [{ kind: 'text', text: 'My draft' }], cursor: 8 }, onSend: vi.fn(), onSave: vi.fn(), onUnsent: vi.fn(), history: recalls };
  const view = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} />
    </KeyMap>,
  );
  const box = screen.getByRole('textbox', { name: 'Prompt' });

  await userEvent.keyboard('{ArrowUp}');
  expect(box.textContent).toBe('Third');
  view.rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PromptBox {...props} draft={{ parts: [{ kind: 'text', text: 'Queued one\nMy draft' }], cursor: 0 }} />
    </KeyMap>,
  );
  expect(box.textContent).toBe('Queued one\nMy draft');
  expect(screen.queryByTestId('unsent-mark')).toBeNull();
  await userEvent.keyboard('{Control>}{End}{/Control}{ArrowDown}!');
  expect(box.textContent).toBe('Queued one\nMy draft!');
  await vi.waitFor(() => expect(draftText(vi.mocked(props.onSave).mock.calls.at(-1)?.[0].parts ?? [])).toBe('Queued one\nMy draft!'));
});

test('a chip menu works with the arrow keys and Enter, and a typed letter closes it and goes into the box at the caret', async () => {
  const picked = vi.fn();
  const values = { permissionMode: 'default', model: 'opus', effort: 'high' };
  const draft: Draft = { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 3 };
  function Box() {
    const [open, setOpen] = useState<RowMenu | null>(null);
    return (
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PromptBox draft={draft} onSend={vi.fn()} onSave={vi.fn()} row={<PromptRow values={values} defaults={values} open={open} onOpen={setOpen} onChange={picked} />} />
      </KeyMap>
    );
  }
  render(<Box />);
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  await userEvent.click(screen.getByRole('button', { name: 'Effort: high' }));
  await userEvent.keyboard('{ArrowUp}{Enter}');
  expect(picked).toHaveBeenCalledWith({ effort: 'medium' });
  expect([screen.queryByRole('listbox'), document.activeElement]).toEqual([null, box]);
  await userEvent.click(screen.getByRole('button', { name: 'Effort: high' }));
  await userEvent.keyboard('es');
  expect([screen.queryByRole('listbox'), box.textContent]).toEqual([null, 'Fixes the build']);
});

test('a paste moves the caret in one step: an empty selection in between closes the keyboard of a phone', async () => {
  const { box } = renderBox();
  await userEvent.click(box);
  await userEvent.keyboard('Read ');
  const emptied = vi.spyOn(Selection.prototype, 'removeAllRanges');
  onTestFinished(() => emptied.mockRestore());

  paste(box, 'notes.md');
  paste(box, Array.from({ length: 40 }, (_, index) => `line ${index}`).join('\n'));

  expect(box.querySelector('[data-paste]')).not.toBeNull();
  expect(box.textContent).toContain('Read notes.md');
  expect(emptied).not.toHaveBeenCalled();
});

test('the box gets its caret back at the place where it was, after a click on another place', async () => {
  const { box } = renderBox({ parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 });
  const away = document.createElement('p');
  away.textContent = 'A reply';
  document.body.append(away);
  onTestFinished(() => away.remove());
  await userEvent.click(away);
  expect(document.activeElement).not.toBe(box);
  box.focus();
  await userEvent.keyboard('!');
  expect(box.textContent).toBe('Fix the build!');
});
