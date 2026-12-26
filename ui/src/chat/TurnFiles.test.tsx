import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ChatTurn } from '@harness/protocol/chat';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from '../keys.tsx';
import { ChatContext, type FileActions } from './context.ts';
import { LargeViewHost } from './previews.tsx';
import { Turn } from './Turn.tsx';

afterEach(cleanup);

const turn: ChatTurn = {
  kind: 'turn',
  id: 'turn-p1',
  work: [],
  counts: { tools: 1, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply: 'Here is [the second](out/b.png), [the notes](C:/work/notes.exe), [a lost one](out/lost.md), and [a share](//server/share/x.png).',
  end: 'reply',
  ms: 1000,
  model: 'claude-opus-5-5',
  finished: '2026-11-09T10:00:00.000Z',
  outputTokens: 10,
  started: '2026-11-09T09:59:59.000Z',
  files: [
    { path: 'C:\\work\\a.png', name: 'a.png', image: true, caption: 'The first image.', size: 10, mtime: 5, exists: true },
    { path: 'C:\\work\\out\\b.png', name: 'b.png', image: true, caption: null, size: 10, mtime: 5, exists: true },
    { path: 'C:\\work\\report.pdf', name: 'report.pdf', image: false, caption: null, size: 2048, mtime: 5, exists: true },
  ],
  links: {
    'out/b.png': { path: 'C:\\work\\out\\b.png', exists: true },
    'C:/work/notes.exe': { path: 'C:\\work\\notes.exe', exists: true },
    'out/lost.md': { path: 'C:\\work\\out\\lost.md', exists: false },
  },
};

const shownIn = (view: HTMLElement): HTMLElement => view.querySelector('img:not([aria-hidden])') as HTMLElement;

function renderTurn(zoomIn = vi.fn()) {
  const files: FileActions = { previewHeight: 400, resize: vi.fn(), open: vi.fn(), program: vi.fn(), show: vi.fn(), menu: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={{ 'zoom.in': zoomIn }}>
      <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', files }}>
        <Turn turn={turn} live={false} />
        <LargeViewHost />
      </ChatContext>
    </KeyMap>,
  );
  return files;
}

test('the files of a Turn show after its reply and before its footer: each image as a large preview under its caption, and any other file as a card', () => {
  renderTurn();

  const article = screen.getByTestId('turn');
  const order = [...article.querySelectorAll('[data-testid="reply"], [data-testid="turn-files"], [data-testid="turn-footer"]')].map((element) => element.getAttribute('data-testid'));
  expect(order).toEqual(['reply', 'turn-files', 'turn-footer']);
  const previews = screen.getAllByTestId('image-preview');
  expect(previews.map((preview) => preview.textContent)).toEqual(['The first image.a.png', 'b.png']);
  expect(within(previews[0] as HTMLElement).getByRole('img').getAttribute('data-src')).toBe('/chat-file?session=s1&path=C%3A%5Cwork%5Ca.png&v=5');
  expect(screen.getByTestId('turn-file-card').textContent).toContain('report.pdf');
});

test('a caption that Claude sent with more than one file shows one time, above the first of them, also when that is no picture', () => {
  const file = (name: string, caption: string | null) => ({ path: `C:\\work\\${name}`, name, image: name.endsWith('.png'), caption, size: 10, mtime: 5, exists: true });
  render(
    <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1' }}>
      <Turn turn={{ ...turn, files: [file('notes.otf', 'The font.'), file('a.png', 'The font.'), file('b.png', 'The font.'), file('c.png', 'The clock.')] }} live={false} />
    </ChatContext>,
  );
  expect([...screen.getByTestId('turn-files').querySelectorAll('figure')].map((item) => item.querySelector('figcaption')?.textContent ?? null)).toEqual(['The font.', null, null, 'The clock.']);
});

test('Ctrl+wheel over a preview makes the previews bigger or smaller, and the window zoom does not change', () => {
  const zoomIn = vi.fn();
  const files = renderTurn(zoomIn);
  const preview = screen.getByRole('button', { name: 'Show a.png at full size' });

  expect(fireEvent.wheel(preview, { deltaY: -100, ctrlKey: true })).toBe(false);
  fireEvent.wheel(preview, { deltaY: 100, ctrlKey: true });

  expect(vi.mocked(files.resize).mock.calls).toEqual([['bigger'], ['smaller']]);
  expect(zoomIn).not.toHaveBeenCalled();
  fireEvent.wheel(screen.getByTestId('reply'), { deltaY: -100, ctrlKey: true });
  expect(zoomIn).toHaveBeenCalledTimes(1);
});

test('a click on a preview shows the image at full size with Open and Show in Explorer, and Esc closes it', () => {
  const files = renderTurn();

  fireEvent.click(screen.getByRole('button', { name: 'Show b.png at full size' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  expect(shownIn(view).getAttribute('src')).toBe('/chat-file?session=s1&path=C%3A%5Cwork%5Cout%5Cb.png&v=5');
  fireEvent.click(within(view).getByRole('button', { name: 'Open' }));
  fireEvent.click(within(view).getByRole('button', { name: 'Show in Explorer' }));
  expect(vi.mocked(files.program).mock.calls).toEqual([['C:\\work\\out\\b.png']]);
  expect(vi.mocked(files.show).mock.calls).toEqual([['C:\\work\\out\\b.png']]);

  act(() => {
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
  });
  expect(screen.queryByRole('dialog', { name: 'Large view' })).toBeNull();
});

test('a click on an image link opens the full view of the Harness with the pictures of the Turn, and Esc closes it', () => {
  const files = renderTurn();

  fireEvent.click(within(screen.getByTestId('reply')).getByRole('link', { name: 'the second' }));

  const view = screen.getByRole('dialog', { name: 'Large view' });
  expect(shownIn(view).getAttribute('src')).toBe('/chat-file?session=s1&path=C%3A%5Cwork%5Cout%5Cb.png&v=5');
  expect(within(view).getByTestId('picture-place').textContent).toBe('2 of 2');
  expect(files.open).not.toHaveBeenCalled();
  act(() => {
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
  });
  expect(screen.queryByRole('dialog', { name: 'Large view' })).toBeNull();
});

test('a path in a code span or bare text is a file link: a click or a double-click opens it once, Enter opens it, the menu key opens the menu, a folder has its kind, and a missing path stays plain code', () => {
  const files: FileActions = { previewHeight: 400, resize: vi.fn(), open: vi.fn(), program: vi.fn(), show: vi.fn(), menu: vi.fn() };
  const named: ChatTurn = {
    ...turn,
    reply: 'Saved as `D:\\shots\\wiki.png`, beside `.playwright-mcp`, see `src/a.ts:42`, and `gone.png`. Also D:\\shots\\wiki.png.',
    files: [{ path: 'D:\\shots\\wiki.png', name: 'wiki.png', image: true, caption: null, size: 10, mtime: 7, exists: true, width: 1280, height: 720 }],
    links: {
      'D:\\shots\\wiki.png': { path: 'D:\\shots\\wiki.png', exists: true },
      '.playwright-mcp': { path: 'C:\\work\\.playwright-mcp', exists: true, folder: true },
      'src/a.ts:42': { path: 'C:\\work\\src\\a.ts', exists: true, line: 42 },
    },
  };
  const sessionMenu = vi.fn();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}} handlers={{ menu: sessionMenu }}>
      <ChatContext value={{ output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', files }}>
        <Turn turn={named} live={false} />
        <LargeViewHost />
      </ChatContext>
    </KeyMap>,
  );
  const reply = screen.getByTestId('reply');
  const links = within(reply).getAllByTestId('file-link');

  expect(links.map((link) => [link.textContent, link.getAttribute('title'), link.querySelector('code') !== null])).toEqual([
    ['D:\\shots\\wiki.png', 'D:\\shots\\wiki.png', true],
    ['.playwright-mcp', 'C:\\work\\.playwright-mcp', true],
    ['src/a.ts:42', 'C:\\work\\src\\a.ts:42', true],
    ['D:\\shots\\wiki.png', 'D:\\shots\\wiki.png', false],
  ]);
  expect(within(reply).getByText('gone.png').closest('a')).toBeNull();

  const [image, folder, code] = links as [HTMLElement, HTMLElement, HTMLElement];
  fireEvent.click(code, { detail: 1 });
  fireEvent.click(code, { detail: 2 });
  fireEvent.doubleClick(code);
  expect(fireEvent.mouseDown(code, { detail: 2 })).toBe(false);
  fireEvent.click(folder, { detail: 0 });
  expect(vi.mocked(files.open).mock.calls).toEqual([['C:\\work\\src\\a.ts', 42, undefined], ['C:\\work\\.playwright-mcp', undefined, true]]);

  fireEvent.keyDown(folder, { key: 'F10', code: 'F10', shiftKey: true });
  fireEvent.contextMenu(code, { clientX: 30, clientY: 40 });
  expect(vi.mocked(files.menu).mock.calls.map(([file, , kind]) => [file, kind])).toEqual([
    ['C:\\work\\.playwright-mcp', { image: false, preview: false, isFolder: true }],
    ['C:\\work\\src\\a.ts', { image: false, preview: false, line: 42 }],
  ]);
  expect(sessionMenu).not.toHaveBeenCalled();

  fireEvent.click(image, { detail: 1 });
  fireEvent.click(image, { detail: 2 });
  const view = screen.getByRole('dialog', { name: 'Large view' });
  fireEvent.click(within(view).getByTestId('picture-stage'), { detail: 2 });
  expect(shownIn(view).getAttribute('src')).toBe('/chat-file?session=s1&path=D%3A%5Cshots%5Cwiki.png&v=7');
  fireEvent.click(within(view).getByTestId('picture-stage'), { detail: 1 });
  expect(screen.queryByRole('dialog', { name: 'Large view' })).toBeNull();

  const thumb = within(screen.getByTestId('image-preview')).getByRole('img');
  expect([thumb.style.width, thumb.style.aspectRatio, thumb.getAttribute('data-src')]).toEqual(['min(711px, 89vh)', '1280 / 720', '/chat-file?session=s1&path=D%3A%5Cshots%5Cwiki.png&v=7']);
});

test('a file link in a reply that is no image opens by the Open rule on a click and opens the file menu on a right-click; a missing file is faint, and a UNC link stays plain text', () => {
  const files = renderTurn();
  const reply = screen.getByTestId('reply');

  fireEvent.click(within(reply).getByRole('link', { name: 'the notes' }));
  fireEvent.contextMenu(within(reply).getByRole('link', { name: 'the notes' }), { clientX: 30, clientY: 40 });

  expect(vi.mocked(files.open).mock.calls).toEqual([['C:\\work\\notes.exe', undefined, undefined]]);
  expect(vi.mocked(files.menu).mock.calls).toEqual([['C:\\work\\notes.exe', { x: 30, y: 40 }, { image: false, preview: false }]]);
  expect(screen.getByTestId('file-link-missing').textContent).toBe('a lost one');
  expect(within(reply).queryByRole('link', { name: 'a lost one' })).toBeNull();
  expect(within(reply).queryByRole('link', { name: 'a share' })).toBeNull();
  expect(reply.textContent).toContain('a share');
});

test('the large view shows a wait until its image loads', async () => {
  renderTurn();
  fireEvent.click(screen.getByRole('button', { name: 'Show b.png at full size' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  expect(await within(view).findByText('Loading the image…')).toBeTruthy();
  fireEvent.load(shownIn(view));
  expect(within(view).queryByText('Loading the image…')).toBeNull();
  act(() => {
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
  });
});

test('an image that does not load ends the wait of the large view and says so', async () => {
  renderTurn();
  fireEvent.click(screen.getByRole('button', { name: 'Show b.png at full size' }));
  const view = screen.getByRole('dialog', { name: 'Large view' });
  fireEvent.error(shownIn(view));
  expect(within(view).queryByText('Loading the image…')).toBeNull();
  expect(within(view).getByRole('alert').textContent).toBe('The image did not load.');
  act(() => {
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
  });
});
