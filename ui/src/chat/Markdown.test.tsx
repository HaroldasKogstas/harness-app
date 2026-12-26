import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ChatContext, noChat } from './context.ts';
import { Markdown } from './Markdown.tsx';
import { numberedLines, readParts, SnippetContext } from './Snippet.tsx';

afterEach(cleanup);

test('Markdown renders no raw HTML: tags show as text, and no script, image, or event handler gets into the page', () => {
  const { container } = render(<Markdown text={'<b>Raw</b> text <script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">'} />);

  expect(container.querySelector('b, script, img, [onerror]')).toBeNull();
  expect(container.textContent).toContain('<b>Raw</b> text <script>alert(1)</script>');
  expect(container.textContent).toContain('<img src="x" onerror="alert(1)">');
});

test('a web link opens in the default browser, and a link to another scheme or a relative path is only text', () => {
  const { container } = render(<Markdown text={'[the guide](https://vitest.dev/guide/mocking), [bad](javascript:alert(1)), and [a file](src/app.ts)'} />);

  const links = [...container.querySelectorAll('a')];
  expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')])).toEqual([
    ['the guide', 'https://vitest.dev/guide/mocking', '_blank', 'noreferrer'],
  ]);
  expect(container.textContent).toContain('the guide, bad, and a file');
});

test('an address in a code span is a link, a pattern of an address is not, and a link with other words shows its address on hover', () => {
  render(<Markdown text={'Open `http://localhost:5173/demo/` now, not `https://example.com/<name>/{id}` and not `curl http://localhost:5173`. See [the docs](https://example.com/docs).'} />);
  const links = screen.getAllByRole('link');
  expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('title')])).toEqual([
    ['http://localhost:5173/demo/', 'http://localhost:5173/demo/', null],
    ['the docs', 'https://example.com/docs', 'https://example.com/docs'],
  ]);
});

test('a harness://session link is a chip that opens the Session at its line, Ctrl+click opens a new Tab, and any other harness link or a link in code is only text', () => {
  const openSession = vi.fn();
  render(
    <ChatContext value={{ output: async () => null, openSession, load: () => {}, focus: null, view: 'normal', page: () => {} }}>
      <Markdown text={'[the waves](harness://session/91a1-dd47?at=c669-1b11), [the Session](<harness://session/91a1-dd47>), [bad](harness://session/x?at=a&run=1), [other](harness://tab/x), and `harness://session/s3`'} />
    </ChatContext>,
  );

  const chips = screen.getAllByTestId('session-link');
  expect(chips.map((chip) => chip.textContent)).toEqual(['the waves', 'the Session']);
  for (const [index, chip] of chips.entries()) fireEvent.click(chip, { ctrlKey: index === 1 });
  expect(openSession.mock.calls).toEqual([
    ['91a1-dd47', { newTab: false, at: { kind: 'message', uuid: 'c669-1b11' } }],
    ['91a1-dd47', { newTab: true }],
  ]);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.getByText('harness://session/s3').tagName).toBe('CODE');
});

test('owner/repo#123 is a chip that opens the issue in the default browser, but not inside code', () => {
  render(<Markdown text={'See octo/demo#42 and (octo/demo#7), but not `octo/demo#9`.'} />);

  const chips = screen.getAllByRole('link');
  expect(chips.map((chip) => [chip.textContent, chip.getAttribute('href'), chip.className, chip.getAttribute('target')])).toEqual([
    ['octo/demo#42', 'https://github.com/octo/demo/issues/42', 'issue-link', '_blank'],
    ['octo/demo#7', 'https://github.com/octo/demo/issues/7', 'issue-link', '_blank'],
  ]);
  expect(screen.getByText('octo/demo#9').tagName).toBe('CODE');
});

test('a path in a code span can break only after a folder, and its text stays the same', () => {
  const { container } = render(<Markdown text={'Open `C:\\work\\demo\\main clock.png` or `src/clock.ts`.\n\n```\nC:\\work\\demo\n```'} />);

  expect([...container.querySelectorAll('p code')].map((code) => [code.textContent, code.innerHTML])).toEqual([
    ['C:\\work\\demo\\main clock.png', 'C:\\<wbr>work\\<wbr>demo\\<wbr>main clock.png'],
    ['src/clock.ts', 'src/<wbr>clock.ts'],
  ]);
  expect(container.querySelector('pre wbr')).toBeNull();
});

test('Markdown renders GitHub tables, lists, and code blocks', () => {
  const { container } = render(<Markdown text={'| Suite | Time |\n|---|---|\n| clock | 0.1 s |\n\n- one\n- two\n\n```ts\nvi.useFakeTimers();\n```'} />);

  expect([...container.querySelectorAll('th, td')].map((cell) => cell.textContent)).toEqual(['Suite', 'Time', 'clock', '0.1 s']);
  expect([...container.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['one', 'two']);
  expect(container.querySelector('pre code')?.textContent).toBe('vi.useFakeTimers();');
});

test('a code block shows its language and highlighted tokens, and its Copy button copies the code text', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<Markdown text={'```ts\nconst limit = 3; // made-up\n```\n\n```\n+--+\n|  |\n```'} />);

  const [typed, plain] = screen.getAllByTestId('code-block');
  expect(within(typed as HTMLElement).getByTestId('code-language').textContent).toBe('ts');
  expect(within(plain as HTMLElement).getByTestId('code-language').textContent).toBe('text');
  expect([...(typed as HTMLElement).querySelectorAll('[class^="hljs-"]')].map((token) => [token.className, token.textContent])).toEqual([
    ['hljs-keyword', 'const'],
    ['hljs-number', '3'],
    ['hljs-comment', '// made-up'],
  ]);

  fireEvent.click(within(typed as HTMLElement).getByRole('button', { name: 'Copy code' }));
  fireEvent.click(within(plain as HTMLElement).getByRole('button', { name: 'Copy code' }));
  expect(writeText.mock.calls).toEqual([['const limit = 3; // made-up'], ['+--+\n|  |']]);
  vi.unstubAllGlobals();
});

test('a code block splits into one line part for each line, also inside a token that spans lines, and its Wrap and Line numbers buttons set the one setting of all snippets', () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const set = vi.fn();
  const text = '```ts\nconst a = `one\n\ntwo`;\nlet b = 2;\n```';
  const { rerender } = render(
    <SnippetContext value={{ wrap: false, numbers: false, set }}>
      <Markdown text={text} />
    </SnippetContext>,
  );

  expect([...document.querySelectorAll('.code-line')].map((line) => line.textContent)).toEqual(['const a = `one', '', 'two`;', 'let b = 2;']);
  fireEvent.click(screen.getByRole('button', { name: 'Wrap' }));
  fireEvent.click(screen.getByRole('button', { name: 'Line numbers' }));
  expect(set.mock.calls).toEqual([['snippetWrap', true], ['snippetLineNumbers', true]]);

  rerender(
    <SnippetContext value={{ wrap: true, numbers: true, set }}>
      <Markdown text={text} />
    </SnippetContext>,
  );
  const pre = document.querySelector('pre') as HTMLElement;
  expect([pre.hasAttribute('data-wrap'), pre.hasAttribute('data-numbers'), pre.style.getPropertyValue('--gutter')]).toEqual([true, true, '1ch']);
  expect(screen.getByRole('button', { name: 'Wrap' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
  expect(writeText.mock.calls).toEqual([['const a = `one\n\ntwo`;\nlet b = 2;']]);
  vi.unstubAllGlobals();
});

test('the text of a Read result with its line numbers gives the lines and the first number, and any other text is no numbered file text', () => {
  expect(numberedLines('125\t# head\n126\t\n127\tbody\n')).toEqual({ start: 125, lines: ['# head', '', 'body'] });
  expect(numberedLines('     1→a\r\n     2→b')).toEqual({ start: 1, lines: ['a', 'b'] });
  expect(numberedLines('1\ta\n3\tb')).toBeNull();
  expect(numberedLines('<system-reminder>x</system-reminder>\n1\ta')).toBeNull();
  expect(numberedLines('')).toBeNull();
});

test('a code block above the size limit and a reply that still streams stay plain', () => {
  render(<Markdown text={`\`\`\`ts\n${'const a = 1;\n'.repeat(2000)}\`\`\``} />);
  expect(document.querySelector('[class^="hljs-"]')).toBeNull();
  cleanup();

  render(<Markdown text={'```ts\nconst a = 1;\n```'} plain />);
  expect(document.querySelector('[class^="hljs-"]')).toBeNull();
});

test('a table scrolls inside its own box', () => {
  const { container } = render(<Markdown text={'| Suite | Time |\n|---|---|\n| clock | 0.1 s |'} />);

  expect(container.querySelector('table')?.parentElement?.className).toBe('table-scroll');
});

test('a Read result that starts or ends with a system reminder gives the reminders apart and the file text as numbered lines', () => {
  expect(readParts('<system-reminder>This memory is 9 days old.</system-reminder>\n1\t---\n2\tname: x\n')).toEqual({ notes: ['This memory is 9 days old.'], start: 1, lines: ['---', 'name: x'] });
  expect(readParts('5\ta\n6\tb\n\n<system-reminder>Check for malware.</system-reminder>\n')).toEqual({ notes: ['Check for malware.'], start: 5, lines: ['a', 'b'] });
  expect(readParts('1\ta')).toEqual({ notes: [], start: 1, lines: ['a'] });
  expect(readParts('<system-reminder>x</system-reminder>\nplain text')).toBeNull();
});

test('a bare path keeps the backslash before a folder such as .demo, and is a link', () => {
  const path = 'C:\\work\\.demo\\notes.md';
  const files = { previewHeight: 0, resize: vi.fn(), open: vi.fn(), program: vi.fn(), show: vi.fn(), menu: vi.fn() };
  render(
    <ChatContext value={{ ...noChat, files }}>
      <Markdown text={`The notes are in ${path}.`} links={{ [path]: { path, exists: true } }} />
    </ChatContext>,
  );
  expect(screen.getByTestId('file-link').textContent).toBe(path);
});

test('the name of a picture in the text is a link to its file', () => {
  const path = 'C:\\work\\demo\\docs\\clock.png';
  const files = { previewHeight: 0, resize: vi.fn(), open: vi.fn(), program: vi.fn(), show: vi.fn(), menu: vi.fn() };
  render(
    <ChatContext value={{ ...noChat, files }}>
      <Markdown text="![The clock](docs/clock.png) and ![Gone](docs/gone.png)" links={{ 'docs/clock.png': { path, exists: true } }} />
    </ChatContext>,
  );
  expect(screen.getByTestId('file-link').textContent).toBe('The clock');
  expect(screen.getByTestId('file-link').title).toBe(path);
  expect(screen.getByText('Gone').tagName).toBe('SPAN');
});
