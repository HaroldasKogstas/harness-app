import { useEffect, useMemo, useRef, useState } from 'react';
import { linesOfHunks, type DiffFile, type DiffHunkAction, type DiffLine, type DiffViewProps, type MenuEntry, type z } from '@harness/extension-api';
import type { FileDiff } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm, plans } from '../confirm.tsx';
import { markFailureShown } from '../failures.ts';
import { errorText, lineText } from '../FileList.tsx';

export type LineTarget = { path: string; oldPath?: string | null; side: 'unstaged' | 'staged'; untracked: boolean; diff: z.infer<typeof FileDiff>; file: DiffFile; reload?(): void };

type Shown = DiffLine;

type Op = 'stage' | 'unstage' | 'discard';

const moves = { stage: { from: 'worktree', to: 'index', reverse: false }, unstage: { from: 'index', to: 'index', reverse: true }, discard: { from: 'worktree', to: 'worktree', reverse: true } } as const;

const busyText = 'Wait for the last line action';

export const shownLines = linesOfHunks;

const keyOf = (line: Shown): string => `${line.kind}${line.old}:${line.now}:${line.text}`;

let owner: object | null = null;

const inDiff = (): boolean => document.activeElement?.closest('[data-diff-host]') != null;

export async function runLines(api: GitUi, repo: string, target: LineTarget, op: Op, picked: readonly Shown[], part: 'hunk' | 'lines', ignoreWhitespace: boolean): Promise<boolean> {
  const changes = picked.filter((line) => line.kind !== ' ');
  if (changes.length === 0) return false;
  const all = shownLines(target.diff.hunks).filter((line) => line.kind !== ' ');
  const whole = target.untracked && changes.length === all.length;
  if (op === 'discard') {
    const sessions = await api.call('sessionsHere', { repo }).then(({ names }) => names, () => []);
    const file = { path: target.path, added: changes.filter((line) => line.kind === '+').length, removed: changes.filter((line) => line.kind === '-').length, untracked: whole };
    if (!(await confirm(plans.discard([file], whole ? 'files' : part, sessions)))) return false;
  }
  try {
    if (op === 'discard' && whole) {
      await api.call('discard', { repo, paths: [target.path], staged: false });
      target.reload?.();
      return true;
    }
    const result = await api.call('applyLines', {
      repo,
      path: target.path,
      ...(target.oldPath == null ? {} : { oldPath: target.oldPath }),
      ...moves[op],
      stamp: target.diff.stamp,
      lines: changes.map((line) => ({ old: line.old, now: line.now, text: line.text })),
    });
    target.reload?.();
    const offer = ignoreWhitespace ? [{ label: 'Stop ignoring white space', run: () => api.setSetting('diffIgnoreWhitespace', false) }] : [];
    if ('stale' in result) {
      api.notice(ignoreWhitespace ? 'The lines do not fit the file. "Ignore white space" is on: turn it off, then select again.' : 'The file changed. Select again.', offer);
      return false;
    }
    if (result.operation.state === 'failed' && ignoreWhitespace && op === 'stage') {
      markFailureShown(result.operation.id);
      api.notice('The stage failed. "Ignore white space" is on: turn it off, then select again.', offer);
    }
    return result.operation.state === 'done';
  } catch (error) {
    api.notice(errorText(error));
    return false;
  }
}

export async function copyLinesPatch(api: GitUi, repo: string, target: LineTarget, picked: readonly Shown[]): Promise<void> {
  const changes = picked.filter((line) => line.kind !== ' ');
  if (changes.length === 0) return;
  const result = await api.call('linesPatch', {
    repo,
    path: target.path,
    ...(target.oldPath == null ? {} : { oldPath: target.oldPath }),
    staged: target.side === 'staged',
    lines: changes.map((line) => ({ old: line.old, now: line.now, text: line.text })),
  });
  if ('stale' in result) api.notice('The file changed. Select again.');
  else api.copy(result.text);
}

export function useLineActions(region: RegionProps, target: LineTarget | null): Pick<DiffViewProps, 'selection' | 'hunkActions'> & { patchMenu?(pressed?: Shown): MenuEntry[][] } {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const ignoreWhitespace = api.useSetting('diffIgnoreWhitespace');
  const [token] = useState(() => ({}));
  const id = target === null ? null : `${target.side}:${target.path}`;
  const [chosen, setChosen] = useState<{ id: string | null; keys: ReadonlySet<string> }>({ id: null, keys: new Set() });
  const [running, setRunning] = useState(false);
  const [sent, setSent] = useState<LineTarget['diff'] | null>(null);
  const busy = running || (sent !== null && sent === target?.diff);
  const lines = useMemo(() => shownLines(target?.diff.hunks ?? []), [target?.diff]);
  const selected = useMemo(() => {
    const found = new Set<number>();
    if (chosen.id !== id || chosen.keys.size === 0) return found;
    lines.forEach((line, index) => {
      if (chosen.keys.has(keyOf(line))) found.add(index);
    });
    return found;
  }, [lines, chosen, id]);

  const run = async (op: Op, picked: readonly Shown[], part: 'hunk' | 'lines'): Promise<void> => {
    if (target === null || busy) return;
    setRunning(true);
    try {
      const done = await runLines(api, repo, target, op, picked, part, ignoreWhitespace);
      if (done) {
        setSent(target.diff);
        setTimeout(() => setSent((now) => (now === target.diff ? null : now)), 1000);
      }
      if (done || part === 'lines') setChosen({ id, keys: new Set() });
    } finally {
      setRunning(false);
    }
  };
  const live = useRef({ run, selected, lines, target });
  live.current = { run, selected, lines, target };

  useEffect(() => {
    if (target === null) return;
    const ready = (): boolean => owner === token && inDiff() && live.current.selected.size > 0;
    const pickedNow = (): Shown[] => [...live.current.selected].sort((a, b) => a - b).flatMap((index) => live.current.lines[index] ?? []);
    const offs = [
      registerCommand('stage', { when: ready, run: () => live.current.run(live.current.target?.side === 'staged' ? 'unstage' : 'stage', pickedNow(), 'lines') }),
      registerCommand('copy', { when: () => ready() && (window.getSelection()?.toString() ?? '') === '', run: () => api.copy(lineText(pickedNow())) }),
      registerCommand('discard', { when: () => ready() && live.current.target?.side === 'unstaged', run: () => live.current.run('discard', pickedNow(), 'lines') }),
    ];
    return () => {
      for (const off of offs) off();
      if (owner === token) owner = null;
    };
  }, [target === null, token]);

  if (target === null) return {};
  const off = busy ? { off: busyText } : {};
  const hunkLines = (hunk: number, indexes: number[] | null): Shown[] => (indexes === null ? lines.filter((line) => line.hunk === hunk) : indexes.flatMap((index) => lines[index] ?? []));
  const action = (op: Op, name: string): DiffHunkAction => ({
    id: op,
    label: () => name,
    ...off,
    run: (hunk, indexes) => void run(op, hunkLines(hunk, indexes), indexes === null ? 'hunk' : 'lines'),
  });
  return {
    selection: {
      lines: selected,
      onChange: (next) => {
        owner = token;
        setChosen({ id, keys: new Set([...next].flatMap((index) => (lines[index] === undefined ? [] : [keyOf(lines[index])]))) });
      },
    },
    hunkActions: target.side === 'staged' ? [action('unstage', 'Unstage')] : [action('stage', 'Stage'), action('discard', 'Discard…')],
    patchMenu: (pressed) => {
      const chosen = [...selected].sort((a, b) => a - b).flatMap((index) => lines[index] ?? []);
      const picked = pressed === undefined || chosen.some((line) => keyOf(line) === keyOf(pressed)) ? chosen : [pressed];
      if (!picked.some((line) => line.kind !== ' ')) return [];
      const lineAction = (op: Op, label: string): MenuEntry => ({ id: `${op}-lines`, label, hint: `${api.name}.${op === 'discard' ? 'discard' : 'stage'}`, ...off, run: () => void run(op, picked, 'lines') });
      const count = picked.length === 1 ? 'the Line' : `${picked.length} Lines`;
      return [target.side === 'staged' ? [lineAction('unstage', `Unstage ${count}`)] : [lineAction('stage', `Stage ${count}`), lineAction('discard', `Discard ${count}…`)], [{ id: 'copy-lines-patch', label: 'Copy the Selected Lines as a Patch', run: () => copyLinesPatch(api, repo, target, picked).catch((error: unknown) => api.notice(errorText(error))) }]];
    },
  };
}
