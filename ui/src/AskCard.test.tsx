import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { StartAsk } from '@harness/protocol/launch';
import { act } from '@testing-library/react';
import { AskCard, askLimitMs } from './AskCard.tsx';

afterEach(cleanup);

const start = (phase: StartAsk['phase'], code: number | null = null): StartAsk => ({ kind: 'start', command: 'start-demo', folder: 'C:\\work\\motor', phase, output: Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join('\n'), code });

const buttons = (): string[] => screen.getAllByRole('button').map((button) => button.textContent ?? '');

test('the Start command card shows the tail of the output and the choices of each phase, and each choice gives its answer', () => {
  const onAnswer = vi.fn();
  const { rerender } = render(<AskCard ask={start('running')} onAnswer={onAnswer} />);
  expect(screen.getByRole('region', { name: 'Running the Start command…' })).toBeTruthy();
  expect(screen.getByTestId('start-output').textContent?.split('\n')).toEqual(Array.from({ length: 12 }, (_, index) => `line ${index + 9}`));
  expect(buttons()).toEqual(['Skip']);
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(onAnswer).toHaveBeenLastCalledWith(true, undefined);

  rerender(<AskCard ask={start('failed', 1)} onAnswer={onAnswer} />);
  expect(screen.getByRole('region', { name: 'The Start command failed' }).textContent).toContain('start-demo ended with code 1.');
  expect(buttons()).toEqual(['Start the Session anyway', 'Cancel']);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onAnswer).toHaveBeenLastCalledWith(false, undefined);

  rerender(<AskCard ask={start('slow')} onAnswer={onAnswer} />);
  expect(buttons()).toEqual(['Keep waiting', 'Start the Session anyway', 'Cancel']);
  fireEvent.click(screen.getByRole('button', { name: 'Keep waiting' }));
  expect(onAnswer).toHaveBeenLastCalledWith(false, true);
  fireEvent.click(screen.getByRole('button', { name: 'Start the Session anyway' }));
  expect(onAnswer).toHaveBeenLastCalledWith(true, undefined);

  rerender(<AskCard ask={{ ...start('blocked'), output: '', reason: 'The Start command needs a Full restart of the Harness first.' }} onAnswer={onAnswer} />);
  expect(screen.getByRole('region', { name: 'The Start command did not run' }).textContent).toContain('The Start command needs a Full restart of the Harness first.');
  expect(buttons()).toEqual(['Start the Session anyway', 'Cancel']);
});

test('a yes answer shows the busy button until the next question or the start', async () => {
  const onAnswer = vi.fn();
  const { rerender } = render(<AskCard ask={{ kind: 'trust', project: 'motor' } as never} onAnswer={onAnswer} />);
  fireEvent.click(screen.getByRole('button', { name: 'Trust' }));
  expect(onAnswer).toHaveBeenLastCalledWith(true, undefined);
  expect(((await screen.findByRole('button', { name: 'Starting the Session…' })) as HTMLButtonElement).disabled).toBe(true);
  rerender(<AskCard ask={start('failed', 1)} onAnswer={onAnswer} />);
  expect(buttons()).toEqual(['Start the Session anyway', 'Cancel']);
});

test('a question that your send brings takes the focus from the Prompt box: a fast second Enter answers nothing, a later Enter gives the main answer, and Esc cancels and gives the box back', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    const onAnswer = vi.fn();
    const page = (ask: Parameters<typeof AskCard>[0]['ask'] | null) => (
      <div data-testid="new-session">
        {ask !== null && <AskCard ask={ask} onAnswer={onAnswer} />}
        <div role="textbox" aria-label="Prompt" tabIndex={0} />
      </div>
    );
    const { rerender } = render(page(null));
    const box = screen.getByRole('textbox', { name: 'Prompt' });
    rerender(page(start('failed', 1)));
    box.focus();
    rerender(page(start('failed', 2)));
    expect(document.activeElement).toBe(box);

    rerender(page({ kind: 'trust', project: 'motor' }));
    const trust = screen.getByRole('button', { name: 'Trust' });
    expect(document.activeElement).toBe(trust);
    now.mockReturnValue(1200);
    expect(fireEvent.keyDown(trust, { key: 'Enter' })).toBe(false);
    now.mockReturnValue(1600);
    expect(fireEvent.keyDown(trust, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(trust, { key: 'Enter', repeat: true })).toBe(false);
    expect(onAnswer).not.toHaveBeenCalled();

    fireEvent.keyDown(trust, { key: 'Escape' });
    expect(onAnswer.mock.calls).toEqual([[false, undefined]]);
    expect(document.activeElement).toBe(box);
  } finally {
    now.mockRestore();
  }
});

test('a wait card shows the spinner and its text with no buttons, as while the worktree of a Fork is made', () => {
  render(<AskCard ask={{ kind: 'wait', text: 'Making the worktree for the Fork…' }} onAnswer={vi.fn()} />);
  const card = screen.getByRole('region', { name: 'Making the worktree for the Fork…' });
  expect(card.querySelector('[data-testid="spinner"]')).not.toBeNull();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

test('a yes answer that gets no answer from the engine server ends its busy state after the time limit and says so', () => {
  vi.useFakeTimers();
  try {
    render(<AskCard ask={{ kind: 'trust', project: 'motor' }} onAnswer={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Trust' }));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole('button', { name: 'Starting the Session…' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(askLimitMs));
    expect((screen.getByRole('button', { name: 'Trust' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('The Harness did not answer. Try again.');
  } finally {
    vi.useRealTimers();
  }
});
