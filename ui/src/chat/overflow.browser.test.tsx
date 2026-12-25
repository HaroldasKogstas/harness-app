import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { keyMap } from '@harness/protocol/keys';
import type { ChatRow, ChatToolCall, ChatUpdate } from '@harness/protocol/chat';
import '../index.css';
import { KeyMap } from '../keys.tsx';
import { ChatView } from './ChatView.tsx';
import { Prompt } from './Prompt.tsx';
import { ActivityLine } from './Activity.tsx';
import { TaskList } from './TaskList.tsx';
import { QueueRows } from './QueueRows.tsx';
import { WaitCards } from './Docked.tsx';
import { Message } from './rows.tsx';

afterEach(cleanup);

const script = ['cd /c/work/the-motor/Assets/UI && python - <<\'PY\'', 'import sys,re,os', ...Array.from({ length: 28 }, (_, line) => `\tv${line} = m.group(${line})`), 'PY'].join('\n');
const wide = 'x'.repeat(5000);
const nasty = [script, `${wide}\tafter`, `a\tb\tc${'\t'.repeat(40)}d`];

function spills(root: HTMLElement): string[] {
  const found: HTMLElement[] = [];
  for (const element of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    if (!(element instanceof HTMLElement)) continue;
    const style = getComputedStyle(element);
    if (style.display === 'inline' || style.display === 'contents' || style.display === 'none') continue;
    if ((style.overflowX === 'visible' && element.scrollWidth > element.clientWidth + 16) || (style.overflowY === 'visible' && element.scrollHeight > element.clientHeight + 16)) found.push(element);
  }
  return found
    .filter((element) => !found.some((other) => other !== element && element.contains(other)))
    .map((element) => `${element.tagName.toLowerCase()}${element.dataset.testid === undefined ? '' : `[${element.dataset.testid}]`}.${element.className.toString()} ${element.scrollWidth}x${element.scrollHeight} in ${element.clientWidth}x${element.clientHeight}: ${(element.textContent ?? '').slice(0, 40)}`);
}

const tool = (id: string, name: string, text: string, more: Partial<ChatToolCall> = {}): ChatToolCall => ({
  kind: 'tool',
  id,
  name,
  label: name,
  argument: text,
  result: text,
  error: false,
  errorText: null,
  quiet: false,
  subagent: null,
  details: text,
  time: null,
  outputFile: null,
  tail: [text],
  activity: text,
  description: text,
  ...more,
});

function rowsOf(text: string, at: number): ChatRow[] {
  const id = (name: string): string => `${name}-${at}`;
  return [
    { kind: 'prompt', id: id('p'), text, time: null, pastes: [] },
    {
      kind: 'turn',
      id: id('turn'),
      work: [
        tool(id('bash'), 'Bash', text),
        tool(id('err'), 'Bash', text, { error: true, errorText: text }),
        tool(id('agent'), 'Agent', text, { subagent: { agentId: 'a1', type: text, name: text, uses: 3, tokens: 10, context: 20, ms: 100, running: true, now: text } }),
        { kind: 'tasks', id: id('tasks'), done: 1, total: 3, now: text },
        { kind: 'notice', id: id('notice'), tone: 'warn', text, resetsAt: null },
        { kind: 'message', id: id('message'), from: text, text },
        { kind: 'report', id: id('report'), title: text, text, time: null },
        { kind: 'child', id: id('child'), sessionId: 's2', name: text },
        { kind: 'hooks', id: id('hooks'), text },
        { kind: 'compaction', id: id('compaction'), preTokens: 1, postTokens: 1, ms: 1, trigger: text, summary: text },
        { kind: 'note', id: id('note'), text },
      ],
      counts: { tools: 3, subagents: 1, thinking: 0, thinkingMs: 0, errors: 1 },
      reply: text,
      end: 'reply',
      ms: 1000,
      model: 'claude-opus-5-5',
      finished: null,
      outputTokens: 10,
      started: null,
    },
    { kind: 'command', id: id('command'), command: text, output: `${text}\n${text}`, time: null },
    { kind: 'shell', id: id('shell'), command: text, output: text, error: false, time: null, folder: text },
    { kind: 'fork-mark', id: id('fork-mark'), source: 's3', name: text, time: null, at: null },
    { kind: 'forks', id: id('forks'), forks: [{ sessionId: 's4', name: text }] },
  ];
}

test('a text with 30 lines, with tabs, or with 5000 characters and no space never leaves its box in the chat view, the Activity line, the Task list, the Queue, or a Docked card', async () => {
  await page.viewport(1000, 900);
  let listener: ((update: ChatUpdate) => void) | undefined;
  const link = {
    output: async () => nasty.join('\n'),
    jump: () => {},
    view: () => {},
    scroll: () => {},
    watch(_sessionId: string, next: (update: ChatUpdate) => void) {
      listener = next;
      return { stop: () => {}, load: () => {}, find: async () => [], jump: () => {} };
    },
  };
  const rows = nasty.flatMap(rowsOf);
  const background = nasty.map((title, index) => ({ id: `bg${index}`, kind: 'shell' as const, title, startedAt: null, line: title, toolUseId: null, stoppable: true }));
  const tasks = nasty.map((subject, index) => ({ subject, active: subject, status: index === 0 ? 'in_progress' : 'pending' }));
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <div data-testid="frame" style={{ display: 'flex', flexDirection: 'column', width: '600px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', height: '700px' }}>
          <ChatView link={link} sessionId="s1" footer={<div style={{ height: '40px' }} />} />
        </div>
        <ActivityLine state={{ kind: 'background' }} phrases={[]} background={background} />
        {nasty.map((text, index) => (
          <ActivityLine key={index} state={{ kind: 'turn', key: 'k', started: null, activity: { text, since: null }, tokens: null, compacting: false }} phrases={[]} background={background} />
        ))}

        <TaskList sessionId="s1" tasks={tasks} running />
        <QueueRows rows={nasty.map((text, index) => ({ uuid: `q${index}`, text, later: false }))} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={() => {}} />
        <WaitCards waits={[{ kind: 'permission', id: 'w1', tool: 'Bash', target: script, input: { command: script }, reason: wide }]} project={wide} onAnswer={() => {}} />
        <WaitCards waits={[{ kind: 'question', id: 'w2', questions: [{ question: script, header: wide, multiSelect: false, options: [{ label: wide, description: script }] }] }]} project="p" onAnswer={() => {}} />
      </div>
    </KeyMap>,
  );
  act(() => listener?.({ header: { project: { path: 'C:/work/demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli', start: null, version: null }, rows, order: rows.map((row) => row.id), live: null, focus: null, view: 'verbose', width: 'text', tasks, background }));
  const frame = screen.getByTestId('frame');
  for (let round = 0; round < 4; round++) for (const button of frame.querySelectorAll<HTMLElement>('[aria-expanded="false"]:not([aria-haspopup])')) fireEvent.click(button);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(spills(frame)).toEqual([]);
  const scroll = screen.getByTestId('chat-scroll');
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
});

test('a name that is wider than the row of a message from another Session is cut at its end and never goes away as a whole', () => {
  render(
    <div style={{ width: 260 }}>
      <Message item={{ kind: 'message', id: 'm1', from: 'Overseer of the demo with a long name', text: 'Run the tests.', session: 's9' }} />
    </div>,
  );
  const name = screen.getByTestId('message-session').getBoundingClientRect();
  expect(name.right).toBeLessThanOrEqual(screen.getByTestId('message').getBoundingClientRect().right);
  expect(name.width).toBeGreaterThan(40);
});

test('a Prompt settles at each narrow width: the link that shows the full Prompt makes its bubble wider, so the fold must not go on and off', async () => {
  const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  for (const text of ['Make two upper case.', 'Fix the build of the demo and run each test again, please.']) {
    for (let width = 24; width <= 420; width += 6) {
      render(
        <div className="flex flex-col" style={{ width }}>
          <Prompt prompt={{ kind: 'prompt', id: `p-${text.length}-${width}`, text, time: null, pastes: [] }} />
        </div>,
      );
      const seen: boolean[] = [];
      for (let count = 0; count < 4; count++) {
        await frame();
        seen.push(screen.queryByRole('button', { name: 'Show the full Prompt' }) !== null);
      }
      expect(new Set(seen.slice(1)).size, `${width} px: ${seen.join(' ')}`).toBe(1);
      cleanup();
    }
  }
});
