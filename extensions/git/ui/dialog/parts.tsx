import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { GitOperationView, SettingName, SettingValue } from '@harness/extension-api';
import type { shared } from '../../shared.ts';
import { SessionsHere } from '../confirm.tsx';
import { markFailureShown } from '../failures.ts';
import type { GitUi } from '../Page.tsx';
import { writeSetting } from '../Settings.tsx';
import { failureHint, inTheWay, waitTexts } from './texts.ts';
import { useKnownInfo, useKnownRefs } from '../branch/state.ts';
import { RefPick, type RefComboProps } from '../phone/RefPick.tsx';

type Name = SettingName<typeof shared>;
type Value<N extends Name> = SettingValue<typeof shared, N>;

export function useSettingChoice<N extends Name>(api: GitUi, name: N): [Value<N>, (value: Value<N>) => void] {
  const stored = api.useSetting(name);
  const [value, setValue] = useState<Value<N>>(stored);
  return [
    value,
    (next) => {
      setValue(next);
      writeSetting(api, name, next);
    },
  ];
}

export function useMemoryChoice<T extends boolean | string>(api: GitUi, key: string, fallback: T): [T, (value: T) => void] {
  const stored = api.useData('dialogMemory')?.choices[key];
  const [value, setValue] = useState<T | null>(null);
  const shown = value ?? (typeof stored === typeof fallback ? (stored as T) : fallback);
  return [
    shown,
    (next) => {
      setValue(next);
      void api.call('setDialogMemory', { choices: { [key]: next } });
    },
  ];
}

export const sameFolder = (folder: string, repo: string): boolean => folder.replace(/[\\/]+$/, '').toLowerCase() === repo.replace(/[\\/]+$/, '').toLowerCase();

export function CommandLine({ command }: { command: string }) {
  return (
    <code data-testid="git-command" title={command} className="block truncate rounded-[3px] bg-well px-2 py-1 font-mono text-xs text-muted">
      $ {command}
    </code>
  );
}

export type RefKind = 'local' | 'remote' | 'tag';

const shownRefs = 300;

export function BranchPicker({ api, repo, label, value, onChange, kinds = ['local', 'remote'], exclude = [] }: { api: GitUi; repo: string; label: string; value: string | null; onChange(name: string): void; kinds?: readonly RefKind[]; exclude?: readonly string[] }) {
  const refs = useKnownRefs(api, repo);
  const names = [
    ...(kinds.includes('local') ? (refs?.branches ?? []).map((branch) => branch.name) : []),
    ...(kinds.includes('remote') ? (refs?.remotes ?? []).flatMap((remote) => remote.branches.map((branch) => (branch.name.startsWith(`${remote.name}/`) ? branch.name : `${remote.name}/${branch.name}`))) : []),
    ...(kinds.includes('tag') ? (refs?.tags ?? []).map((tag) => tag.name) : []),
  ].filter((name) => !exclude.includes(name));
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted">{label}</span>
      <RefCombo api={api} label={label} value={value ?? ''} options={names.map((name) => ({ value: name, label: name }))} onChange={onChange} placeholder="Pick a branch" />
    </div>
  );
}

export type RefOption = { value: string; label: string };

export function refMatches(options: readonly RefOption[], typed: string | null): readonly RefOption[] {
  const needle = (typed ?? '').trim().toLowerCase();
  if (needle === '') return options;
  const hits = options.filter((option) => option.label.toLowerCase().includes(needle));
  const starts = (option: RefOption): boolean => option.label.toLowerCase().startsWith(needle) || option.label.toLowerCase().includes(`/${needle}`);
  return [...hits.filter(starts), ...hits.filter((option) => !starts(option))];
}

export const RefCombo = (props: RefComboProps) => (props.api.usePhone() ? <RefPick {...props} /> : <WindowRefCombo {...props} />);

function WindowRefCombo({ api, id, label, value, options, onChange, free = false, disabled = false, placeholder, className = '' }: RefComboProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = refMatches(options, typed);
  const shown = matches.slice(0, shownRefs);
  const text = free ? value : (typed ?? options.find((option) => option.value === value)?.label ?? value);
  const close = (): void => {
    setOpen(false);
    setActive(-1);
    setTyped(null);
  };
  api.usePopup(open ? close : null, () => [box.current]);
  useLayoutEffect(() => {
    list.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);
  const show = (): void => {
    setOpen(true);
    setActive(options.findIndex((option) => option.value === value));
  };
  const pick = (option: RefOption | undefined): void => {
    if (option !== undefined && option.value !== value) onChange(option.value);
    close();
  };
  const key = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      setActive((at) => Math.max(0, Math.min(shown.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (shown[active] !== undefined || !free) pick(shown[active] ?? shown[0]);
      else close();
    } else if (event.key === 'Tab' && open && shown[active] !== undefined) pick(shown[active]);
  };
  return (
    <span ref={box} data-own-keys className={`select-box ${className}`}>
      <input
        ref={field}
        id={id}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        className={`field h-7 min-w-0 flex-1 pr-7 text-ellipsis ${text === '' || (!free && value === '' && typed === null) ? '' : 'font-mono text-sm'}`}
        value={text}
        placeholder={placeholder ?? 'Type to filter'}
        disabled={disabled}
        spellCheck={false}
        onChange={(event) => {
          const now = event.target.value;
          setTyped(!free && typed === null && now.startsWith(text) && now !== text ? now.slice(text.length) : now);
          setOpen(true);
          setActive(free ? -1 : 0);
          if (free) onChange(event.target.value);
        }}
        onFocus={(event) => !free && event.target.select()}
        onClick={() => !free && !open && show()}
        onKeyDown={key}
      />
      <button type="button" tabIndex={-1} aria-label={`The list: ${label}`} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => (open ? close() : (field.current?.focus(), show()))} className="absolute inset-y-0 right-0 grid w-7 place-items-center text-faint hover:text-text">
        <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open && (
        <div className="drop">
          <div ref={list} id={listId} role="listbox" aria-label={label} className="flex max-h-72 min-h-0 flex-col overflow-y-auto">
            {shown.map((option, index) => (
              <div
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                data-active={index === active || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => pick(option)}
                className={`option ${option.value === '' ? '' : 'font-mono text-sm'}`}
              >
                <span className="min-w-0 truncate">{option.label}</span>
              </div>
            ))}
            {matches.length > shownRefs && <div className="px-3 py-1 text-faint">and {matches.length - shownRefs} more. Type to filter.</div>}
            {shown.length === 0 && <div className="px-3 py-1 text-faint">{free ? 'A new name' : 'No match'}</div>}
          </div>
        </div>
      )}
    </span>
  );
}

export const endAtConflict = async (run: Promise<{ operation: GitOperationView }>): Promise<{ operation: GitOperationView } | null> => {
  const answer = await run;
  return answer.operation.failure === 'conflict' ? null : answer;
};

export const stashHelp =
  (label: string, on: boolean, turnOn: () => void) =>
  (failed: GitOperationView, again: () => void): ReactNode =>
    on || !inTheWay(failed) ? null : (
      <button
        type="button"
        className="btn btn-secondary h-7 flex-none"
        onClick={() => {
          turnOn();
          again();
        }}
      >
        {label}
      </button>
    );

export type ChangesChoice = 'keep' | 'stash' | 'discard';

const changesLabels: ReadonlyArray<[ChangesChoice, string]> = [
  ['stash', 'Stash and reapply'],
  ['keep', "Don't change"],
  ['discard', 'Discard changes'],
];

export function ChangesChoicePicker({ api, repo, value, onChange, choices = ['keep', 'stash', 'discard'] }: { api: GitUi; repo: string; value: ChangesChoice; onChange(value: ChangesChoice): void; choices?: readonly ChangesChoice[] }) {
  const counts = useKnownInfo(api, repo)?.counts;
  if (counts === undefined || counts === null || counts.staged + counts.unstaged + counts.conflicted === 0) return null;
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="pb-1 text-muted">Uncommitted changes</legend>
      {changesLabels
        .filter(([choice]) => choices.includes(choice))
        .map(([choice, label]) => (
          <api.Radio key={choice} name="git-changes" checked={value === choice} onChange={() => onChange(choice)}>
            {label}
          </api.Radio>
        ))}
    </fieldset>
  );
}

type ForecastKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert';
type ForecastAnswer = { conflicts: string[] | null; upToDate: boolean; fastForward: boolean };

export function ForecastLine({ api, repo, kind, refs }: { api: GitUi; repo: string; kind: ForecastKind; refs: readonly string[] }) {
  const [answer, setAnswer] = useState<ForecastAnswer | 'wait' | null>(null);
  const key = refs.join('\n');
  useEffect(() => {
    if (key === '') return;
    let live = true;
    setAnswer('wait');
    api.call('forecast', { repo, kind, refs: key.split('\n') }).then(
      (result) => live && setAnswer(result),
      () => live && setAnswer(null),
    );
    return () => {
      live = false;
    };
  }, [api, repo, kind, key]);
  if (answer === 'wait') return <api.Wait text={waitTexts.conflicts} />;
  if (answer === null || answer.conflicts === null) return null;
  if (answer.upToDate) return <p className="text-muted">Already up to date. Nothing to do.</p>;
  if (answer.conflicts.length > 0) {
    const shown = answer.conflicts.slice(0, 5).join(', ');
    return (
      <p data-testid="git-forecast" className="text-red">
        Conflicts in {answer.conflicts.length === 1 ? '1 file' : `${answer.conflicts.length} files`}: {shown}
        {answer.conflicts.length > 5 ? ', ...' : ''}
      </p>
    );
  }
  return (
    <p data-testid="git-forecast" className="text-green">
      {answer.fastForward ? 'A fast-forward. No conflicts.' : 'No conflicts.'}
    </p>
  );
}

export function SessionNote({ api, repo }: { api: GitUi; repo: string }) {
  const [names, setNames] = useState<readonly string[]>([]);
  useEffect(() => {
    let live = true;
    api.call('sessionsHere', { repo }).then(
      (result) => live && setNames(result.names),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repo]);
  return <SessionsHere names={names} />;
}

export function RepoChangedNote({ api, repo }: { api: GitUi; repo: string | null }) {
  const head = api.useData('repo', repo)?.head.sha;
  const first = useRef<string | null | undefined>(undefined);
  if (first.current === undefined && head !== undefined) first.current = head;
  if (head === undefined || first.current === undefined || head === first.current) return null;
  return <p className="text-acc2">The Repo changed. Check the values.</p>;
}

export function useRunning(api: GitUi, repo: string | null, since: number | null, folder = repo ?? ''): GitOperationView | null {
  const path = api.useData('repo', repo)?.path ?? folder;
  const view = api.useData('operations')?.find((item) => since !== null && item.startedAt >= since - 1000 && (sameFolder(item.folder, path) || sameFolder(item.folder, folder)));
  return view === undefined || view.endedAt !== null ? null : view;
}

const shownOutput = 20_000;

export function OutputText({ output, className = 'max-h-48' }: { output: string; className?: string }) {
  const box = useRef<HTMLPreElement>(null);
  const text = output.trimEnd();
  const shown = text.length > shownOutput ? text.slice(-shownOutput) : text;
  useLayoutEffect(() => {
    if (box.current !== null) box.current.scrollTop = box.current.scrollHeight;
  }, [shown]);
  if (shown === '') return null;
  return (
    <pre ref={box} data-testid="git-failure-output" className={`overflow-auto rounded-[3px] bg-well p-2 font-mono text-xs break-words whitespace-pre-wrap text-muted select-text ${className}`}>
      {shown}
    </pre>
  );
}

export function OperationFailure({ view, children }: { view: GitOperationView; children?: ReactNode }) {
  const text = view.state === 'canceled' ? 'The operation was canceled.' : failureHint(view) || 'git failed.';
  useEffect(() => {
    markFailureShown(view.id);
  }, [view.id]);
  return (
    <div role="alert" className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-red">{text}</p>
        {children}
      </div>
      <OutputText output={view.output} />
    </div>
  );
}
