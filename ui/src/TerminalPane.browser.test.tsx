import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { TerminalView } from '@harness/protocol/terminals';
import './index.css';
import { KeyMap } from './keys.tsx';
import { TerminalPane } from './TerminalPane.tsx';
import { createTerminalOutputs } from './terminalOutputs.ts';

beforeAll(async () => {
  await page.viewport(620, 520);
  await new Promise((done) => setTimeout(done, 100));
});

afterEach(cleanup);

const terminals = (count: number): TerminalView[] => Array.from({ length: count }, (_, index) => ({ id: `t${index}`, sessionId: 's1', shell: 'powershell', folder: 'C:\\work', name: `Terminal ${index + 1}`, code: null, asleep: false }));

function renderPane(count: number, fill: boolean): void {
  const none = (): void => {};
  render(
    <div style={{ display: 'flex', width: 500, height: 440, marginTop: 60, overflow: 'hidden', flexDirection: 'column', justifyContent: 'flex-end' }}>
      <KeyMap rows={keyMap} runCommand={none}>
        <TerminalPane terminals={terminals(count)} height={200} fill={fill} outputs={createTerminalOutputs()} focus={0} onNew={none} onClose={none} onInput={none} onResize={none} onTitle={none} onWake={none} onAddToPrompt={none} onHeight={none} onFill={none} onHide={none} View={() => <div className="flex-1" />} />
      </KeyMap>
    </div>,
  );
}

const inReach = (element: Element): boolean => {
  const box = element.getBoundingClientRect();
  return [box.left + 2, box.right - 2].every((x) => element.contains(document.elementFromPoint(x, (box.top + box.bottom) / 2)));
};

test('each shell of the shell menu is in reach, in a pane at the bottom, in a pane that fills the column, and next to ten Terminals', async () => {
  for (const [count, fill] of [[1, false], [1, true], [10, false]] as const) {
    renderPane(count, fill);
    screen.getByRole('button', { name: 'New Terminal with a shell' }).click();
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => [item.textContent, inReach(item)])).toEqual([['Windows PowerShell', true], ['Git Bash', true], ['Command Prompt', true]]);
    cleanup();
  }
});

test('with ten Terminals, the one that shows is in view with its ×', () => {
  renderPane(10, false);
  expect(inReach(screen.getByRole('tab', { selected: true }))).toBe(true);
  expect(inReach(screen.getByRole('button', { name: 'Close Terminal 10' }))).toBe(true);
});
