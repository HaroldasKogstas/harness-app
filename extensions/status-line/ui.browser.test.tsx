import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import '../../ui/src/index.css';
import type { UiApi } from '@harness/extension-api';
import { StatusLine, type Extensions } from '../../ui/src/extensions.tsx';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

test.each(['main', 'feature/start-screen'])('in a low status line with little room, the Git part keeps the name of the branch %s after its last slash and its whole numbers', async (branch) => {
  await page.viewport(1200, 300);
  const data: Record<string, unknown> = {
    session: { name: 'Read all the docs of the demo', folder: 'C:\\work\\demo' },
    git: { branch, commit: null, worktree: null, added: 6355, removed: 6271 },
  };
  const api = { useData: (name: string) => data[name], useGuard: () => () => ({ on: true }), renameSession: async () => null, openPathMenu: () => {}, runCommand: async () => true, openSession: () => {} } as unknown as UiApi<typeof shared>;
  const modules = (definition.setup(api).modules ?? []).filter((module) => module.id === 'session' || module.id === 'git').map((module) => ({ ...module, id: `status-line.${module.id}`, extension: 'status-line' }));
  const extensions = { modules, pages: [], commands: [], runCommand: async () => false, settingsSections: [], settingIssues: () => [], chatRenderers: [], panes: [], chatHeaderItems: [], chatStripItems: [], turnEndItems: [], backgrounds: [], windowBackgrounds: [], newSessionActions: [], railParts: [] } as unknown as Extensions;
  render(
    <div data-testid="row" className="status-low" style={{ width: 900 }}>
      <StatusLine extensions={extensions} layout={modules.map((module) => module.id)} sessionId="s1" low={{ open: false, onOpen: () => {}, onKeepRows: () => {} }} />
    </div>,
  );
  const row = screen.getByTestId('row');
  const part = screen.getByRole('button', { name: /^Git / });
  const [place, numbers] = part.querySelector('.status-brief')?.children as unknown as [HTMLElement, HTMLElement];
  const shown = (): number => {
    const part = place.lastElementChild as HTMLElement;
    const text = part.firstChild as Text;
    const box = part.getBoundingClientRect();
    return Array.from({ length: text.length }, (_, at) => {
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      return range.getBoundingClientRect();
    }).filter((letter) => letter.right <= box.right + 0.5 && letter.top < box.bottom).length;
  };

  for (const width of [900, 420, 300]) {
    row.style.width = `${width}px`;
    await new Promise((done) => setTimeout(done, 80));
    const slot = part.closest('.slot') as HTMLElement;
    expect(slot.inert).toBe(false);
    const tail = branch.slice(Math.max(0, branch.lastIndexOf('/')));
    expect(shown()).toBeGreaterThanOrEqual(width === 900 ? tail.length : Math.min(tail.length, 5));
    if (width === 900) expect(place.scrollWidth).toBeLessThanOrEqual(place.clientWidth + 1);
    expect(numbers.getBoundingClientRect().right).toBeLessThanOrEqual(slot.getBoundingClientRect().right);
    expect(numbers.scrollWidth).toBeLessThanOrEqual(numbers.offsetWidth + 1);
  }
});
