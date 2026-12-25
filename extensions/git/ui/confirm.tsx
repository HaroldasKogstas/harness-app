import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GitUi } from './Page.tsx';
import { useFocusBack } from './dialog/focus-back.ts';

export type ConfirmItem = { text: string; detail?: string };

export type ConfirmPlan = { title: string; alert?: string; items: readonly ConfirmItem[]; note?: string; sessions?: readonly string[]; confirm: string; safe?: boolean; plain?: boolean };

export type Losses = { files: ReadonlyArray<{ path: string }>; total: number; made?: { commits: ReadonlyArray<{ sha: string }>; more: number } };

type Loading = { title: string; wait: string; confirm: string };

type Ask = { plan: ConfirmPlan | null; loading: Loading | null; answer(yes: boolean): void };

let asks: readonly Ask[] = [];
let hosts: readonly object[] = [];
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function confirm(plan: ConfirmPlan): Promise<boolean> {
  if (hosts.length === 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    const ask: Ask = {
      plan,
      loading: null,
      answer: (yes) => {
        asks = asks.filter((item) => item !== ask);
        emit();
        resolve(yes);
      },
    };
    asks = [...asks, ask];
    emit();
  });
}

export async function confirmLoaded(loading: Loading, load: () => Promise<ConfirmPlan>): Promise<boolean> {
  if (hosts.length === 0) return false;
  let answered: (yes: boolean) => void = () => {};
  const answer = new Promise<boolean>((resolve) => (answered = resolve));
  let shown: Ask;
  const show = (plan: ConfirmPlan | null): void => {
    const next: Ask = {
      plan,
      loading,
      answer: (yes) => {
        asks = asks.filter((item) => item !== next);
        emit();
        answered(yes);
      },
    };
    asks = plan === null ? [...asks, next] : asks.map((item) => (item === shown ? next : item));
    shown = next;
    emit();
  };
  show(null);
  try {
    const plan = await load();
    if (asks.includes(shown!)) show(plan);
  } catch (error) {
    if (asks.includes(shown!)) shown!.answer(false);
    throw error;
  }
  return answer;
}

const openTexts = { files: 'More files changed while this question was open.', commits: 'Another commit was made while this question was open.' } as const;

export function grew(seen: Losses, now: Losses): keyof typeof openTexts | null {
  const files = new Set(seen.files.map((file) => file.path));
  if (now.total > seen.total || now.files.some((file) => !files.has(file.path))) return 'files';
  const commits = new Set(seen.made?.commits.map((commit) => commit.sha));
  return now.made?.commits.some((commit) => !commits.has(commit.sha)) === true ? 'commits' : null;
}

export async function confirmLosses<T>(ask: { load(): Promise<T>; lost(value: T): Losses; plan(value: T): ConfirmPlan; loading?: Loading }): Promise<T | null> {
  let more: keyof typeof openTexts | null = null;
  for (;;) {
    let seen: T | undefined;
    const alert = more === null ? {} : { alert: openTexts[more] };
    const read = async (): Promise<ConfirmPlan> => {
      seen = await ask.load();
      return { ...ask.plan(seen), ...alert };
    };
    const yes = await (ask.loading === undefined ? confirm(await read()) : confirmLoaded(ask.loading, read));
    if (!yes || seen === undefined) return null;
    const now = await ask.load();
    more = grew(ask.lost(seen), ask.lost(now));
    if (more === null) return now;
  }
}

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const nameOf = (file: string): string => file.split(/[\\/]/).pop() ?? file;
const lostNote = (changed: number, untracked: number): string => (untracked === 0 ? 'These changes are lost.' : changed === 0 ? (untracked === 1 ? 'The file goes to the Recycle Bin.' : 'The files go to the Recycle Bin.') : 'Untracked files go to the Recycle Bin. Other changes are lost.');

export type DiscardFile = { path: string; added: number; removed: number; untracked: boolean };

export const plans = {
  discard(files: readonly DiscardFile[], part: 'files' | 'hunk' | 'lines' = 'files', sessions: readonly string[] = []): ConfirmPlan {
    const what = part === 'hunk' ? 'this hunk' : part === 'lines' ? 'the selected lines' : files.length === 1 ? nameOf(files[0]?.path ?? '') : plural(files.length, 'file');
    return { title: `Discard the changes of ${what}?`, items: files.map((file) => ({ text: file.path, detail: file.untracked ? 'untracked' : `+${file.added} −${file.removed}` })), note: lostNote(files.filter((file) => !file.untracked).length, files.filter((file) => file.untracked).length), sessions, confirm: 'Discard' };
  },
  discardAll(changed: number, untracked: number, sessions: readonly string[] = []): ConfirmPlan {
    return { title: 'Discard all changes?', items: [...(changed === 0 ? [] : [{ text: plural(changed, 'changed file') }]), ...(untracked === 0 ? [] : [{ text: plural(untracked, 'untracked file') }])], note: lostNote(changed, untracked), sessions, confirm: 'Discard all' };
  },
  dropStashes(stashes: ReadonlyArray<{ message: string; files: number }>): ConfirmPlan {
    return { title: stashes.length === 1 ? 'Delete the stash?' : `Delete ${stashes.length} stashes?`, items: stashes.map((stash) => ({ text: stash.message, detail: plural(stash.files, 'file') })), note: `${stashes.length === 1 ? 'The stash leaves' : 'The stashes leave'} the list. For 20 seconds, "Undo" brings ${stashes.length === 1 ? 'it' : 'them'} back.`, confirm: 'Delete' };
  },
  rewritePushed(remote: string, commits: ReadonlyArray<{ sha: string; subject: string }>, action: string): ConfirmPlan {
    return { title: 'Rewrite pushed commits?', items: commits.map((commit) => ({ text: commit.subject, detail: commit.sha.slice(0, 7) })), note: pushedNote(commits.length, remote), confirm: action };
  },
  removeLock(age: string, older: ReadonlyArray<string | null>): ConfirmPlan {
    return {
      title: 'Remove the index.lock file?',
      items: [{ text: `The file is ${age} old.` }, ...older.map((since) => ({ text: since === null ? 'A git process runs, and its start is unknown.' : `A git process runs since ${since}.` }))],
      note: older.length === 0 ? 'No git process that runs now can hold this file.' : `The page does not see the folder of a git process. ${older.length === 1 ? 'If it works' : 'If one of them works'} in this Repo, for example a commit with an open editor, wait until it ends.`,
      confirm: 'Remove the lock',
    };
  },
};

const shownItems = 200;
const shownSessions = 3;

export const pushedNote = (commits: number, remote: string): string => `${commits === 1 ? 'This commit is' : 'These commits are'} on ${remote}. The branch then needs a force push.`;

export function sessionsText(names: readonly string[]): string {
  if (names.length === 1) return `A Session runs in this folder: ${names[0]}`;
  const more = names.length - shownSessions;
  return `${names.length} Sessions run in this folder: ${names.slice(0, shownSessions).join(', ')}${more > 0 ? `, and ${more} more` : ''}`;
}

export function SessionsHere({ names }: { names: readonly string[] }) {
  return names.length === 0 ? null : <p className="text-acc2 [overflow-wrap:anywhere]">{sessionsText(names)}</p>;
}

export function ConfirmHost({ api }: { api: GitUi }) {
  const [token] = useState(() => ({}));
  const ask = useSyncExternalStore(subscribe, () => asks[0]);
  const last = useSyncExternalStore(subscribe, () => hosts.at(-1));
  useEffect(() => {
    hosts = [...hosts, token];
    emit();
    return () => {
      hosts = hosts.filter((host) => host !== token);
      emit();
    };
  }, [token]);
  useFocusBack(ask !== undefined && last === token);
  if (ask === undefined || last !== token) return null;
  if (ask.plan === null) {
    const { title, wait, confirm: label } = ask.loading ?? { title: '', wait: '', confirm: '' };
    return (
      <div className="contents" onMouseDown={(event) => event.stopPropagation()}>
        <api.Dialog
          title={title}
          onClose={() => ask.answer(false)}
          footer={
            <>
              <button type="button" onClick={() => ask.answer(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="button" disabled className="btn btn-danger">
                {label}
              </button>
            </>
          }
        >
          <api.Wait text={wait} />
        </api.Dialog>
      </div>
    );
  }
  const { plan } = ask;
  const more = plan.items.length - shownItems;
  return (
    <div className="contents" onMouseDown={(event) => event.stopPropagation()}>
      <api.Dialog
        title={plan.title}
        onClose={() => ask.answer(false)}
        footer={
          <>
            <button type="button" onClick={() => ask.answer(false)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="button" autoFocus={plan.safe === true} onClick={() => ask.answer(true)} className={`btn ${plan.safe === true || plan.plain === true ? 'btn-primary' : 'btn-danger'}`}>
              {plan.confirm}
            </button>
          </>
        }
      >
        {plan.alert !== undefined && <p className="text-acc2">{plan.alert}</p>}
        {plan.items.length > 0 && (
          <ul className="flex flex-col gap-1">
            {plan.items.slice(0, shownItems).map((item, index) => (
              <li key={index} data-testid="confirm-item" className="flex justify-between gap-3">
                <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{item.text}</span>
                {item.detail !== undefined && <span className="flex-none font-mono text-xs text-muted">{item.detail}</span>}
              </li>
            ))}
          </ul>
        )}
        {more > 0 && <p className="text-muted">and {more} more</p>}
        <SessionsHere names={plan.sessions ?? []} />
        {plan.note !== undefined && <p className="text-muted">{plan.note}</p>}
      </api.Dialog>
    </div>
  );
}
