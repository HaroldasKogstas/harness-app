import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ChatBackgroundTask, ChatLive, ChatToolCall, ChatTurn } from '@harness/protocol/chat';
import { ActivityLine, activityState, fitCount, phraseMs, pickPhrase, videoOf } from './Activity.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tool = (id: string, name: string): ChatToolCall => ({ kind: 'tool', id, name, label: name, argument: '', result: null, error: false, errorText: null, quiet: false, subagent: null, details: null, time: null, outputFile: null, tail: null });

const turn: ChatTurn = {
  kind: 'turn',
  id: 'turn-p1',
  work: [],
  counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply: '',
  end: null,
  ms: null,
  started: '2026-10-02T12:40:00.000Z',
  model: null,
  finished: null,
  outputTokens: null,
};

const live: ChatLive = { startedAt: Date.parse('2026-10-02T12:40:00.000Z'), outputTokens: 7500, now: null, reply: '', toolSeconds: null, waiting: null, activity: { text: 'Run npm test', since: Date.parse('2026-10-02T12:41:08.000Z') } };

const order = (): string[] => [...screen.getByTestId('activity-line').querySelectorAll('[data-testid]')].map((part) => (part as HTMLElement).dataset.testid ?? '');

test('the line of a running Turn shows the ring, a phrase with an ellipsis, the Turn time, the action with its own time, and the tokens, and both times grow each second', () => {
  vi.useFakeTimers({ now: new Date('2026-10-02T12:41:12.000Z') });
  render(<ActivityLine state={activityState(turn, live, [], [])} phrases={['Bamboozling']} />);

  const line = screen.getByTestId('activity-line');
  expect(line.querySelector('.live')).not.toBeNull();
  expect(screen.getByTestId('activity-phrase').textContent).toBe('Bamboozling…');
  expect(screen.getByTestId('activity-turn-time').textContent).toBe('1m 12s');
  expect(screen.getByTestId('activity-text').textContent).toBe('Run npm test');
  expect(screen.getByTestId('activity-time').textContent).toBe('4s');
  expect(screen.getByTestId('activity-tokens').textContent).toBe('7.5k tokens');
  expect(order()).toEqual(['spinner', 'activity-phrase', 'activity-turn-time', 'activity-text', 'activity-time', 'activity-tokens']);
  expect(line.getAttribute('data-hover')).toBe('Run npm test');
  expect(screen.getByTestId('activity-text').className).toContain('truncate');

  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByTestId('activity-turn-time').textContent).toBe('1m 15s');
  expect(screen.getByTestId('activity-time').textContent).toBe('7s');
});

test('a phrase never comes two times in a row, a new one comes every 10 seconds, and an empty list starts the line with the action', () => {
  expect(pickPhrase(['Baking', 'Brewing'], 'Baking', () => 0)).toBe('Brewing');
  expect(pickPhrase(['Baking'], 'Baking', () => 0)).toBe('Baking');
  expect(pickPhrase([], null)).toBeNull();

  vi.useFakeTimers({ now: new Date('2026-10-02T12:41:12.000Z') });
  const phrases = ['Baking', 'Brewing', 'Churning'];
  const { rerender } = render(<ActivityLine state={activityState(turn, live, [], [])} phrases={phrases} />);
  const seen = [screen.getByTestId('activity-phrase').textContent];
  for (let step = 0; step < 6; step++) {
    act(() => vi.advanceTimersByTime(phraseMs));
    seen.push(screen.getByTestId('activity-phrase').textContent);
  }
  seen.forEach((phrase, index) => {
    expect(phrases.map((item) => `${item}…`)).toContain(phrase);
    if (index > 0) expect(phrase).not.toBe(seen[index - 1]);
  });

  rerender(<ActivityLine state={activityState(turn, live, [], [])} phrases={[]} />);
  expect(screen.queryByTestId('activity-phrase')).toBeNull();
  expect(order().slice(0, 2)).toEqual(['spinner', 'activity-text']);
});

test('the action of a transcript is the newest running call with +N, else the task in progress, else a faint wait for Claude; a Session of another program shows no tokens', () => {
  vi.useFakeTimers({ now: new Date('2026-10-02T12:41:00.000Z') });
  const call = (id: string, activity: string, time: string): ChatToolCall => ({ ...tool(id, 'Read'), activity, time });
  const running: ChatTurn = { ...turn, work: [call('t1', 'Read a.ts', '2026-10-02T12:40:00.000Z'), { ...tool('t2', 'Grep'), result: '3 matches' }, call('t3', 'Read b.ts', '2026-10-02T12:40:55.000Z')] };
  const tasks = [
    { subject: 'Write the test', active: 'Writing the test', status: 'completed' },
    { subject: 'Fix the code', active: 'Fixing the code', status: 'in_progress' },
  ];
  const { rerender } = render(<ActivityLine state={activityState(running, null, tasks, [])} phrases={[]} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('Read b.ts +1');
  expect(screen.getByTestId('activity-time').textContent).toBe('5s');
  expect(screen.getByTestId('activity-turn-time').textContent).toBe('1m 0s');
  expect(screen.queryByTestId('activity-tokens')).toBeNull();

  rerender(<ActivityLine state={activityState({ ...running, work: [] }, null, tasks, [])} phrases={[]} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('Fixing the code');
  expect(screen.queryByTestId('activity-time')).toBeNull();

  rerender(<ActivityLine state={activityState({ ...running, work: [] }, null, [], [])} phrases={[]} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('Waiting for Claude');
  expect(screen.getByTestId('activity-text').className).toContain('text-faint');
});

test('a hook that takes longer than 2 seconds is the action, with its own time', () => {
  vi.useFakeTimers({ now: new Date('2026-10-02T12:41:01.000Z') });
  const started = Date.parse('2026-10-02T12:41:00.000Z');
  const state = activityState(turn, { ...live, activity: { text: 'Run the tests', since: started }, hook: { text: 'Waiting for the hook PreToolUse:Bash', since: started } }, [], []);
  render(<ActivityLine state={state} phrases={[]} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('Run the tests');
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByTestId('activity-text').textContent).toBe('Waiting for the hook PreToolUse:Bash');
  expect(screen.getByTestId('activity-time').textContent).toBe('3s');
});

test('no line while a card waits for you, background tasks after the Turn or during a wait show their count, compaction says so, and an idle Session shows no line', () => {
  vi.useFakeTimers({ now: new Date('2026-10-02T12:41:12.000Z') });
  const waits = { ...live, waiting: { kind: 'permission', text: 'git push' } } as const;
  const { rerender, container } = render(<ActivityLine state={activityState(turn, waits, [], [])} phrases={['Baking']} />);
  expect(container.innerHTML).toBe('');

  const task = (id: string, title: string): ChatBackgroundTask => ({ id, kind: 'shell', title, startedAt: null, line: null, toolUseId: id, stoppable: false });
  const two = [task('b1', 'Run the merge gate'), task('b2', 'Design the Git page')];
  rerender(<ActivityLine state={activityState(turn, waits, [], two)} phrases={['Baking']} background={two} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('2 background tasks:');

  rerender(<ActivityLine state={activityState(null, null, [], two)} phrases={['Baking']} background={two} />);
  let line = screen.getByTestId('activity-line');
  expect(line.dataset.state).toBe('background');
  expect(screen.getByTestId('activity-text').textContent).toBe('2 background tasks:');
  expect(screen.getByTestId('activity-names').textContent).toBe('Run the merge gate · Design the Git page');
  expect(line.querySelector('.live')).not.toBeNull();
  rerender(<ActivityLine state={activityState(null, null, [], two.slice(0, 1))} phrases={['Baking']} background={two.slice(0, 1)} />);
  expect(screen.getByTestId('activity-text').textContent).toBe('1 background task:');

  rerender(<ActivityLine state={activityState(turn, { ...live, compacting: true }, [], [])} phrases={['Baking']} />);
  line = screen.getByTestId('activity-line');
  expect(line.dataset.state).toBe('compacting');
  expect(line.textContent).toBe('Compacting the conversation…1m 12s7.5k tokens');

  rerender(<ActivityLine state={activityState(null, null, [], [])} phrases={['Baking']} />);
  expect(container.innerHTML).toBe('');
});

test('the Activity line shows as many task names as fit, at least one, and keeps room for the +N of the rest', () => {
  expect(fitCount([50, 60, 70], 20, 200)).toBe(3);
  expect(fitCount([50, 60, 70], 20, 150)).toBe(2);
  expect(fitCount([50, 60, 70], 20, 129)).toBe(1);
  expect(fitCount([300, 60], 20, 100)).toBe(1);
});

test('running subagents show the Agents running video in the place of the Thinking video, also while Claude thinks; with no subagent or with the setting off, the Thinking video shows as before', () => {
  const thinks = activityState(turn, live, [], []);
  const waits = activityState(turn, { ...live, waiting: { kind: 'permission', text: 'git push' } }, [], []);
  const afterTurn = { kind: 'background' } as const;
  expect(videoOf('background', true, thinks, true)).toEqual({ place: 'background', clip: 'agents' });
  expect(videoOf('block', true, thinks, true)).toEqual({ place: 'block', clip: 'agents' });
  expect(videoOf('off', true, thinks, true)).toEqual({ place: 'background', clip: 'agents' });
  expect(videoOf('background', true, afterTurn, true)).toEqual({ place: 'background', clip: 'agents' });
  expect(videoOf('background', true, thinks, false)).toEqual({ place: 'background', clip: 'thinking' });
  expect(videoOf('block', false, thinks, true)).toEqual({ place: 'block', clip: 'thinking' });
  expect(videoOf('off', false, thinks, true)).toBeNull();
  expect(videoOf('off', true, thinks, false)).toBeNull();
  expect(videoOf('background', false, waits, true)).toBeNull();
  expect(videoOf('background', true, afterTurn, false)).toBeNull();
});
