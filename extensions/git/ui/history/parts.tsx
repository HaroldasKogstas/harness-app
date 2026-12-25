import { useEffect, type ReactNode } from 'react';
import { commitDate } from '../CommitList.tsx';
import type { GitUi } from '../Page.tsx';
import { ageOf, useFileViews } from './views.ts';

const steps = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => step / 7);

export function selectedLines(host: Element | null, fallback: number): [number, number] {
  const selection = window.getSelection();
  if (host === null || selection === null || selection.isCollapsed) return [fallback, fallback];
  const numbers: number[] = [];
  for (const row of host.querySelectorAll('[data-row]')) {
    if (!selection.containsNode(row, true)) continue;
    const cell = [...row.querySelectorAll<HTMLElement>('[data-kind]')].filter((one) => one.dataset.kind !== '-').at(-1);
    const number = Number(cell === undefined ? '' : ([...cell.querySelectorAll('span.text-right')].at(-1)?.textContent ?? ''));
    if (Number.isInteger(number) && number > 0) numbers.push(number);
  }
  if (numbers.length === 0) return [fallback, fallback];
  return [Math.min(...numbers, fallback), Math.max(...numbers, fallback)];
}

export const focusView = (box: Element | null): void => (box?.querySelector<HTMLElement>('[data-view-shown] :is([role="list"], [data-view-main])') ?? (box as HTMLElement | null))?.focus();

export function useViewFocus(ready: boolean): void {
  useEffect(() => {
    if (ready && document.activeElement?.matches('[data-large-view]') === true) focusView(document.activeElement);
  }, [ready]);
}

export const ageOpacity = (age: number): number => 0.12 + 0.88 * age;

export function TimeLine({ range }: { range: { oldest: number; newest: number } }) {
  if (range.oldest === 0) return null;
  return (
    <span data-testid="time-line" title="The age of the commits: older to newer" className="flex flex-none items-center gap-1.5 text-xs text-faint">
      <span>{commitDate(range.oldest).split(' ').slice(0, 3).join(' ')}</span>
      <span aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-[2px] border border-line">
        {steps.map((step) => (
          <span key={step} className="w-3 bg-acc2" style={{ opacity: ageOpacity(step) }} />
        ))}
      </span>
      <span>{commitDate(range.newest).split(' ').slice(0, 3).join(' ')}</span>
    </span>
  );
}

export function AgeMark({ time, range, className = '' }: { time: number; range: { oldest: number; newest: number }; className?: string }) {
  return <span aria-hidden="true" className={`bg-acc2 ${className}`} style={{ opacity: ageOpacity(ageOf(time, range)) }} />;
}

export function ViewHeader({ title, path, children, onClose }: { title: string; path: string; children?: ReactNode; onClose(): void }) {
  return (
    <div className="flex h-9 flex-none items-center gap-3 border-b border-line px-3">
      <span className="flex-none text-base font-semibold text-text">{title}</span>
      <span className="min-w-0 truncate font-mono text-sm text-muted" title={path}>
        {path}
      </span>
      <span className="flex-1" />
      {children}
      <button type="button" onClick={onClose} className="btn btn-secondary h-7 flex-none">
        {useFileViews().length > 1 ? 'Back' : 'Close'}
      </button>
    </div>
  );
}

export function ReadState({ api, file, done, error, count, onCancel, onAgain }: { api: GitUi; file: string; done: boolean; error: string | null; count?: string; onCancel(): void; onAgain(): void }) {
  if (!done) {
    return (
      <span className="flex flex-none items-center gap-2">
        <api.Wait text={`Reading the history of ${file}…${count === undefined ? '' : ` ${count}`}`} className="text-sm" />
        <button type="button" onClick={onCancel} className="btn btn-secondary h-7">
          Cancel
        </button>
      </span>
    );
  }
  if (error === null) return null;
  return (
    <span className="flex min-w-0 flex-none items-center gap-2">
      <span role="alert" className="max-w-[360px] truncate text-sm text-red" title={error}>
        {error}
      </span>
      <button type="button" onClick={onAgain} className="btn btn-secondary h-7">
        Read again
      </button>
    </span>
  );
}
