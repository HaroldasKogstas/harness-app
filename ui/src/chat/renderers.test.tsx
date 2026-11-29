import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ChatRendererSpec } from '@harness/extension-api';
import type { ChatToolCall } from '@harness/protocol/chat';
import { ChatContext, type ChatActions } from './context.ts';
import { ToolCalls } from './rows.tsx';

afterEach(cleanup);

const call: ChatToolCall = { kind: 'tool', id: 'toolu_1', name: 'SampleTool', label: 'Sample', argument: 'made-up', result: 'done', error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null };

function renderWith(renderers: ChatRendererSpec[]) {
  const detail = vi.fn(async () => ({ input: { text: 'made-up' }, result: null, error: false, meta: null, files: [] }));
  const actions: ChatActions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', renderers, detail };
  render(
    <ChatContext value={actions}>
      <ToolCalls calls={[call]} />
    </ChatContext>,
  );
  return detail;
}

test('a chat renderer of an Extension shows under the line of its tool call, with the detail of the call', async () => {
  const detail = renderWith([{ id: 'sample.echo', tools: ['Sample*'], component: ({ call: view, detail: shown }) => <p data-testid="echo">{`${view.name}: ${String(shown.input.text)}`}</p> }]);
  await waitFor(() => expect(screen.getByTestId('echo').textContent).toBe('SampleTool: made-up'));
  expect(detail).toHaveBeenCalledWith('toolu_1');
  expect(screen.getByTestId('tool-label').textContent).toBe('Sample');
});

test('a renderer that throws, or one that does not take the call, leaves only the plain line, and no renderer asks for no detail', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const detail = renderWith([
    {
      id: 'sample.broken',
      tools: ['SampleTool'],
      component: () => {
        throw new Error('The renderer fails.');
      },
    },
    { id: 'sample.never', tools: ['SampleTool'], when: () => false, component: () => <p data-testid="never" /> },
  ]);
  await waitFor(() => expect(detail).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(document.querySelector('[data-renderer="sample.broken"]')).toBeNull();
  expect(screen.queryByTestId('never')).toBeNull();
  expect(screen.getByTestId('tool-label').textContent).toBe('Sample');
  cleanup();

  expect(renderWith([])).not.toHaveBeenCalled();
});

test('a line renderer draws the line of its call in place of the plain line, its toggle opens the core view under it, and when it throws the plain line comes back', async () => {
  renderWith([{ id: 'sample.line', tools: ['SampleTool'], line: true, component: ({ call: view, open, onToggle }) => <button type="button" data-testid="own-line" onClick={onToggle}>{`${view.label} ${open ? 'open' : 'shut'}`}</button> }]);
  await waitFor(() => expect(screen.getByTestId('own-line').textContent).toBe('Sample shut'));
  expect(screen.queryByTestId('tool-label')).toBeNull();
  screen.getByTestId('own-line').click();
  await waitFor(() => expect(screen.getByTestId('own-line').textContent).toBe('Sample open'));
  expect(screen.getByTestId('tool-output')).toBeTruthy();
  cleanup();

  vi.spyOn(console, 'error').mockImplementation(() => {});
  renderWith([
    {
      id: 'sample.line',
      tools: ['SampleTool'],
      line: true,
      component: () => {
        throw new Error('The line fails.');
      },
    },
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByTestId('tool-label').textContent).toBe('Sample');
});

test('a renderer that takes no detail draws its line in the first render and asks for no detail, also when the detail is gone', () => {
  const detail = renderWith([{ id: 'sample.lane', tools: ['SampleTool'], line: true, detail: false, component: ({ call: view }) => <p data-testid="own-lane">{view.label}</p> }]);
  expect(screen.getByTestId('own-lane').textContent).toBe('Sample');
  expect(detail).not.toHaveBeenCalled();
  cleanup();

  const gone = vi.fn(async () => null);
  const actions: ChatActions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', renderers: [{ id: 'sample.lane', tools: ['SampleTool'], line: true, detail: false, component: ({ call: view }) => <p data-testid="own-lane">{view.label}</p> }], detail: gone };
  render(
    <ChatContext value={actions}>
      <ToolCalls calls={[call]} />
    </ChatContext>,
  );
  expect(screen.getByTestId('own-lane').textContent).toBe('Sample');
});

test('a card renderer shows a wait under the line while the details of its call load', async () => {
  const actions: ChatActions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', renderers: [{ id: 'sample.card', tools: ['SampleTool'], component: () => <p data-testid="card" /> }], detail: () => new Promise(() => {}) };
  render(
    <ChatContext value={actions}>
      <ToolCalls calls={[call]} />
    </ChatContext>,
  );
  expect(await screen.findByText('Reading the details of the tool call…')).toBeTruthy();
  expect(screen.queryByTestId('card')).toBeNull();
});

test('a failed read of the details ends the wait of a card renderer', async () => {
  const actions: ChatActions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {}, sessionId: 's1', renderers: [{ id: 'sample.card', tools: ['SampleTool'], component: () => <p data-testid="card" /> }], detail: () => Promise.reject(new Error('made-up detail error')) };
  render(
    <ChatContext value={actions}>
      <ToolCalls calls={[call]} />
    </ChatContext>,
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.queryByText('Reading the details of the tool call…')).toBeNull();
});
