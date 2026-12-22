import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GitUi } from './Page.tsx';
import { useFocusBack } from './dialog/focus-back.ts';

export type ConfirmItem = { text: string; detail?: string };

export type ConfirmPlan = { title: string; items: readonly ConfirmItem[]; note?: string; sessions?: readonly string[]; confirm: string; safe?: boolean };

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
    return { title: stashes.length === 1 ? 'Delete the stash?' : `Delete ${stashes.length} stashes?`, items: stashes.map((stash) => ({ text: stash.message, detail: plural(stash.files, 'file') })), note: `The changes of ${stashes.length === 1 ? 'this stash' : 'these stashes'} are lost.`, confirm: 'Delete' };
  },
  rewritePushed(remote: string, commits: ReadonlyArray<{ sha: string; subject: string }>, action: string): ConfirmPlan {
    return { title: 'Rewrite pushed commits?', items: commits.map((commit) => ({ text: commit.subject, detail: commit.sha.slice(0, 7) })), note: `These commits are on ${remote}. The branch then needs a force push.`, confirm: action };
  },
  removeLock(ageMs: number): ConfirmPlan {
    return { title: 'Remove the index.lock file?', items: [{ text: `The file is ${Math.round(ageMs / 1000)} s old.` }], note: 'No git process runs in this Repo.', confirm: 'Remove the lock' };
  },
};

const shownItems = 200;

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
              <button type="button" disabled className="btn btn-primary">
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
            <button type="button" autoFocus={plan.safe === true} onClick={() => ask.answer(true)} className="btn btn-primary">
              {plan.confirm}
            </button>
          </>
        }
      >
        {plan.items.length > 0 && (
          <ul className="flex flex-col gap-1">
            {plan.items.slice(0, shownItems).map((item, index) => (
              <li key={index} data-testid="confirm-item" className="flex justify-between gap-3">
                <span className="truncate font-mono">{item.text}</span>
                {item.detail !== undefined && <span className="flex-none font-mono text-[11px] text-muted">{item.detail}</span>}
              </li>
            ))}
          </ul>
        )}
        {more > 0 && <p className="text-muted">and {more} more</p>}
        {plan.sessions?.map((name) => (
          <p key={name} className="text-acc2">
            A Session runs in this folder: {name}
          </p>
        ))}
        {plan.note !== undefined && <p className="text-muted">{plan.note}</p>}
      </api.Dialog>
    </div>
  );
}
