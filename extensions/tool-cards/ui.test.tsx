import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ChatRendererProps, ChatToolView, SubagentLane, ToolDetail, UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

function setup() {
  const api = {
    name: 'tool-cards',
    runCommand: vi.fn(async () => false),
    openPath: vi.fn(),
    showInExplorer: vi.fn(),
    useOpensFiles: () => true,
    Picture: ({ src, name, height, path }: { src: string; name: string; height: number; path?: string }) => <img src={src} alt={name} height={height} title={path} />,
    AudioPlayer: ({ name }: { name: string }) => <p data-testid="audio-player">{name}</p>,
  } as unknown as UiApi<typeof shared>;
  const renderers = definition.setup(api).chatRenderers ?? [];
  const show = (id: string, name: string, detail: Partial<ToolDetail>, images = 0): void => {
    const renderer = renderers.find((item) => item.id === id);
    const call: ChatToolView = { id: 'toolu_1', name, label: name, argument: '', result: null, error: false, images, subagent: null };
    const props: ChatRendererProps = { sessionId: 's1', call, detail: { input: {}, result: null, error: false, meta: null, files: [], ...detail }, open: false, onToggle: () => {} };
    if (renderer === undefined) throw new Error(`No renderer ${id}`);
    const Component = renderer.component;
    render(<Component {...props} />);
  };
  return { api, renderers, show };
}

test('an Edit shows its diff with line numbers, red and green lines, "Show all N lines" after 12 lines, and a click asks diff-review for that file', () => {
  const { api, show } = setup();
  const lines = [...Array.from({ length: 10 }, (_, index) => ` same ${index}`), '-old', '+new', '+more', '+most'];
  show('diff', 'Edit', { input: { file_path: 'C:\work\a.ts' }, meta: { structuredPatch: [{ oldStart: 40, newStart: 40, lines }] } });

  const shown = screen.getByTestId('inline-diff').querySelectorAll('[data-kind]');
  expect(shown).toHaveLength(12);
  expect(shown[0]?.textContent).toBe('40 same 0');
  expect(shown[10]?.getAttribute('data-kind')).toBe('remove');
  expect(shown[11]?.textContent).toBe('50+new');
  fireEvent.click(screen.getByRole('button', { name: 'Show all 14 lines' }));
  expect(screen.getByTestId('inline-diff').querySelectorAll('[data-kind]')).toHaveLength(14);

  fireEvent.click(screen.getByRole('button', { name: 'Open C:\work\a.ts in the Turn diff' }));
  expect(api.runCommand).toHaveBeenCalledWith('diff-review.open-file', { sessionId: 's1', args: JSON.stringify({ toolUseId: 'toolu_1', file: 'C:\work\a.ts' }) });
});

test('a Write of a new file shows its first 6 lines', () => {
  const { show } = setup();
  show('diff', 'Write', { input: { file_path: 'C:\work\b.md', content: Array.from({ length: 9 }, (_, index) => `Line ${index + 1}\n`).join('') } });
  const shown = screen.getByTestId('inline-diff').querySelectorAll('[data-kind="add"]');
  expect([...shown].map((line) => line.textContent)).toEqual(['1+Line 1', '2+Line 2', '3+Line 3', '4+Line 4', '5+Line 5', '6+Line 6']);
  expect(screen.getByRole('button', { name: 'Show all 9 lines' })).toBeTruthy();
});

test('a failed Edit or Write shows no diff', () => {
  const { show } = setup();
  show('diff', 'Edit', { error: true, input: { file_path: 'C:\\work\\a.ts', old_string: 'a', new_string: 'b' } });
  show('diff', 'Write', { error: true, input: { file_path: 'C:\\work\\b.md', content: 'Line 1' } });
  expect(screen.queryByTestId('inline-diff')).toBeNull();
});

test('a tool image shows as a picture of its Turn, the picture of a Read has the name and the path of its file, and only calls with images ask for it', () => {
  const { renderers, show } = setup();
  expect(renderers.find((item) => item.id === 'images')?.when?.({ id: 'x', name: 'Bash', label: 'Bash', argument: '', result: null, error: false, images: 0, subagent: null })).toBe(false);
  show('images', 'mcp__browser__shot', { result: [{ kind: 'text', text: 'A shot.' }, { kind: 'image', mime: 'image/png', src: '/tool-media?i=0' }] }, 1);

  expect(screen.getByRole('img', { name: 'mcp__browser__shot image 2' }).getAttribute('src')).toBe('/tool-media?i=0');
  cleanup();
  show('images', 'Read', { input: { file_path: 'C:\\work\\demo\\menu.png' }, result: [{ kind: 'image', mime: 'image/png', src: '/tool-media?i=1' }] }, 1);
  expect(screen.getByRole('img', { name: 'menu.png' }).getAttribute('title')).toBe('C:\\work\\demo\\menu.png');
});

test('a WebSearch call shows its sources, and a WebFetch call its page', () => {
  const { show } = setup();
  show('sources', 'WebSearch', { result: [{ kind: 'text', text: 'Web search results for query: "x"\n\nLinks: [{"title":"Made-up page","url":"https://example.com/a"}]\n\nMore text.' }] });
  expect(screen.getByRole('link', { name: 'Made-up page' }).getAttribute('href')).toBe('https://example.com/a');
  expect(screen.getByTestId('web-sources').textContent).toContain('example.com');
  cleanup();
  show('sources', 'WebFetch', { input: { url: 'https://example.org/b' } });
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.org/b');
});

test('a file that Claude sends shows a card with its name, size, Open, and Show in Explorer, and an audio file gets the player', () => {
  const { api, show } = setup();
  show('files', 'SendUserFile', { files: [{ path: 'C:\work\out\report.wav', name: 'report.wav', size: 2048, mime: 'audio/wav', src: '/tool-file?i=0' }] });

  expect(screen.getByTestId('file-card').textContent).toContain('report.wav2.0 KB');
  expect(screen.getByTestId('audio-player').textContent).toBe('report.wav');
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show in Explorer' }));
  expect(api.openPath).toHaveBeenCalledWith('C:\work\out\report.wav');
  expect(api.showInExplorer).toHaveBeenCalledWith('C:\work\out\report.wav');
});

test('an Artifact shows a link card, and findings use the same card frame', () => {
  const { show } = setup();
  show('cards', 'Artifact', { input: { title: 'Made-up chart' }, result: [{ kind: 'text', text: 'Published at https://claude.ai/artifact/123.' }] });
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://claude.ai/artifact/123');
  cleanup();
  show('cards', 'ReportFindings', { input: { findings: [{ short_summary: 'A made-up bug' }, { short_summary: 'Another one' }] } });
  expect(screen.getByTestId('tool-card').textContent).toBe('2 findingsA made-up bugAnother one');
});

const lane: SubagentLane = { agentId: 'x1', type: 'Explore', name: 'Check the suites', uses: 12, tokens: 23_400, context: 48_200, ms: 75_000, running: true, now: 'Read a.ts' };

function showLane(subagent: SubagentLane) {
  const { renderers } = setup();
  const renderer = renderers.find((item) => item.id === 'lanes');
  if (renderer === undefined) throw new Error('No lane renderer');
  const call: ChatToolView = { id: 't1', name: 'Agent', label: 'Agent', argument: 'Check the suites', result: null, error: false, images: 0, subagent };
  expect(renderer.line).toBe(true);
  expect(renderer.when?.(call)).toBe(true);
  expect(renderer.when?.({ ...call, subagent: null })).toBe(false);
  const onToggle = vi.fn();
  const Component = renderer.component;
  render(<Component sessionId="s1" call={call} detail={{ input: {}, result: null, error: false, meta: null, files: [] }} open={false} onToggle={onToggle} />);
  return onToggle;
}

test('a running lane shows the name, the type, a bar of its tool uses, the tokens, the time, a live dot, and the tool call that runs now; a click opens its tool calls', () => {
  const onToggle = showLane(lane);
  const row = screen.getByTestId('subagent-lane');
  expect(row.textContent).toContain('Check the suites');
  expect(row.textContent).toContain('Explore');
  expect(row.textContent).toContain('12 tools · 23.4k tokens · 1m 15s');
  expect(screen.getByTestId('lane-tokens').getAttribute('title')).toBe('Context at the end: 48.2k tokens');
  expect(screen.getByTestId('lane-live')).toBeTruthy();
  expect(screen.queryByTestId('lane-done')).toBeNull();
  expect(screen.getByTestId('lane-bar').getAttribute('style')).toContain('width: 24%');
  expect(screen.getByTestId('lane-now').textContent).toBe('now: Read a.ts');
  fireEvent.click(row);
  expect(onToggle).toHaveBeenCalled();
});

test('a finished lane shows a check and no now line', () => {
  showLane({ ...lane, uses: 1, tokens: null, context: null, ms: 900, running: false, now: null });
  expect(screen.getByTestId('lane-done')).toBeTruthy();
  expect(screen.queryByTestId('lane-live')).toBeNull();
  expect(screen.queryByTestId('lane-now')).toBeNull();
  expect(screen.getByTestId('subagent-lane').textContent).toContain('1 tool · — tokens · 0.9s');
});
