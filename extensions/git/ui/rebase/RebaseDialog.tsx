import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { clock, dayWithYear, type z } from '@harness/extension-api';
import type { ChangedFile } from '../../shared.ts';
import type { GitUi } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm, plans } from '../confirm.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { useSettingChoice } from '../dialog/parts.tsx';
import { Split, type Pane } from '../Split.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { FileDiffView, StatusMark, errorText, useDiffOptions } from '../FileList.tsx';
import { RebaseRows } from '../phone/RebaseRows.tsx';
import { actionLooks, actionNames, autosquash, changeOf, fullMessage, hasAutosquash, headOf, joins, messageKind, messageOf, moveRows, planRows, problemOf, setAction, shiftRows, stepsOf, typeMessage, type Action, type PlanRow } from './plan.ts';

type Changed = z.infer<typeof ChangedFile>;
type Loaded = { rows: PlanRow[]; onto: string | null; merges: number };

export const shortDate = (time: number): string => `${dayWithYear(time)} ${clock(time)}`;

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export function remoteOf(upstream: string | null | undefined, remotes: readonly { name: string }[] | undefined): string {
  return upstream?.split('/')[0] ?? remotes?.[0]?.name ?? 'the remote';
}

const listPane: Pane = { key: 'rebase.list', label: 'Width of the commits of the rebase', sized: 'first', unit: 'share', initial: 0.535, least: 280, restLeast: 220 };

const unchanged = 'Nothing changes yet. Set an action or move a row.';

export type RebaseDialogProps = { api: GitUi; repo: string; from: string | null; branch: string | null; onClose(): void };

export function RebaseDialog({ api, repo, from, branch, onClose }: RebaseDialogProps) {
  const [loaded, setLoaded] = useState<Loaded | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    api.call('rebasePlan', { repo, from, branch }).then(
      (plan) => live && setLoaded({ rows: planRows(plan.rows), onto: plan.onto, merges: plan.merges }),
      (error: unknown) => live && setLoaded({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, from, branch]);
  if (loaded === null || 'error' in loaded) {
    return (
      <api.Dialog
        title="Interactive rebase"
        onClose={onClose}
        footer={
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        }
      >
        {loaded === null ? <api.Wait text={waitTexts.plan} /> : <p role="alert" className="text-red">{loaded.error}</p>}
      </api.Dialog>
    );
  }
  if (loaded.rows.length === 0) {
    return (
      <api.Dialog
        title="Interactive rebase"
        onClose={onClose}
        footer={
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        }
      >
        <p className="text-muted">No commits come after this commit on the branch. Pick an older commit.</p>
      </api.Dialog>
    );
  }
  return <Planner api={api} repo={repo} branch={branch} loaded={loaded} onClose={onClose} />;
}

function Planner({ api, repo, branch, loaded, onClose }: { api: GitUi; repo: string; branch: string | null; loaded: Loaded; onClose(): void }) {
  const phone = api.usePhone();
  const data = api.useData('repo', repo);
  const refs = api.useData('refs', repo);
  const [head] = useState(() => data?.head.sha ?? null);
  const name = branch ?? data?.head.branch ?? 'HEAD';
  const initial = loaded.rows;
  const squashable = hasAutosquash(initial);
  const [rows, setRows] = useState<PlanRow[]>(() => (squashable ? autosquash(initial) : initial));
  const [squashOn, setSquashOn] = useState(squashable);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set([initial.at(-1)?.sha ?? '']));
  const [focus, setFocus] = useState<string>(initial.at(-1)?.sha ?? '');
  const [anchor, setAnchor] = useState<string>(focus);
  const [backup, setBackup] = useSettingChoice(api, 'rebaseBackup');
  const [updateRefs, setUpdateRefs] = useSettingChoice(api, 'interactiveRebaseUpdateRefs');
  const [autostash, setAutostash] = useSettingChoice(api, 'rebaseAutostash');
  const [dropAt, setDropAt] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef({ selected });
  latest.current = { selected };

  const shown = useMemo(() => [...rows].reverse(), [rows]);
  const change = changeOf(rows, initial, loaded.merges);
  const problem = problemOf(rows);
  const changes = data == null ? 0 : data.counts.staged + data.counts.unstaged + data.counts.conflicted;
  const remote = remoteOf(data?.upstream?.ref, refs?.remotes);
  const focusIndex = rows.findIndex((row) => row.sha === focus);
  const focusRow = rows[focusIndex];

  useEffect(() => {
    const inList = (): boolean => {
      const active = document.activeElement;
      return active?.closest('[data-rebase-list]') != null && !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement);
    };
    const act = (action: Action) => () => setRows((current) => setAction(current, latest.current.selected, action));
    const offs = [
      registerCommand('rebase-pick', { when: inList, run: act('pick') }),
      registerCommand('rebase-reword', { when: inList, run: act('reword') }),
      registerCommand('rebase-edit', { when: inList, run: act('edit') }),
      registerCommand('rebase-squash', { when: inList, run: act('squash') }),
      registerCommand('rebase-fixup', { when: inList, run: act('fixup') }),
      registerCommand('rebase-drop', { when: inList, run: act('drop') }),
      registerCommand('rebase-move-up', { when: inList, run: () => setRows((current) => shiftRows(current, latest.current.selected, 1)) }),
      registerCommand('rebase-move-down', { when: inList, run: () => setRows((current) => shiftRows(current, latest.current.selected, -1)) }),
    ];
    list.current?.focus();
    return () => {
      for (const off of offs) off();
    };
  }, []);

  useEffect(() => {
    list.current?.querySelector(`[data-sha="${focus}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  const choose = (sha: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void => {
    setFocus(sha);
    if (event.shiftKey) {
      const a = shown.findIndex((row) => row.sha === anchor);
      const b = shown.findIndex((row) => row.sha === sha);
      const [low, high] = a < b ? [a, b] : [b, a];
      setSelected(new Set(shown.slice(Math.max(0, low), high + 1).map((row) => row.sha)));
      return;
    }
    setAnchor(sha);
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(selected);
      if (next.has(sha) && next.size > 1) next.delete(sha);
      else next.add(sha);
      setSelected(next);
      return;
    }
    setSelected(new Set([sha]));
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = shown.findIndex((row) => row.sha === focus);
    const target = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : null;
    if (target === null || event.altKey) return;
    event.preventDefault();
    const row = shown[Math.max(0, Math.min(shown.length - 1, target))];
    if (row !== undefined) choose(row.sha, { shiftKey: event.shiftKey, ctrlKey: false, metaKey: false });
  };

  const dragStart = (event: DragEvent<HTMLDivElement>, sha: string): void => {
    if (!selected.has(sha)) {
      setSelected(new Set([sha]));
      setAnchor(sha);
      setFocus(sha);
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', sha);
  };

  const dragOver = (event: DragEvent<HTMLDivElement>, index: number): void => {
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    setDropAt(index + (event.clientY > box.top + box.height / 2 ? 1 : 0));
  };

  const drop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (dropAt === null) return;
    const moving = selected.size > 0 ? selected : new Set([event.dataTransfer.getData('text/plain')]);
    setRows((current) => moveRows(current, moving, current.length - dropAt));
    setDropAt(null);
  };

  const setMessage = (index: number, message: string): void => setRows((current) => typeMessage(current, index, message));

  const toggleSquash = (on: boolean): void => {
    setSquashOn(on);
    setRows((current) => {
      if (on) return autosquash(current);
      const order = new Map(initial.map((row, index) => [row.sha, index]));
      return [...current].sort((a, b) => (order.get(a.sha) ?? 0) - (order.get(b.sha) ?? 0)).map((row) => (/^(fixup|squash|amend)! /.test(row.subject) && joins(row.action) ? { ...row, action: 'pick' } : row));
    });
  };

  const run = async () => {
    if (change.pushed.length > 0 && !(await confirm(plans.rewritePushed(remote, change.pushed, 'Rebase')))) throw new Error('The rebase did not start.');
    const answer = await api.call('rebaseRun', { repo, onto: loaded.onto, branch, rows: stepsOf(rows), backup, updateRefs, autosquash: squashOn, autostash: changes > 0 && autostash, expect: head === null ? {} : { head } });
    return answer.operation.failure === 'conflict' ? null : answer;
  };

  const asking = useRef(false);
  const cancel = async (): Promise<void> => {
    if (change.from === null) return onClose();
    if (asking.current) return;
    asking.current = true;
    const yes = await confirm({ title: 'Throw the rebase plan away?', items: [{ text: `${name}: the actions and the order that you set` }], note: 'Nothing changes in the Repo.', confirm: 'Throw it away' });
    asking.current = false;
    if (yes) onClose();
  };

  const command = [
    backup ? `git branch backup/${name}-<time> &&` : null,
    'git rebase --interactive',
    updateRefs ? '--update-refs' : null,
    changes > 0 && autostash ? '--autostash' : null,
    loaded.onto === null ? '--root' : loaded.onto.slice(0, 7),
    branch,
  ]
    .filter((part) => part !== null)
    .join(' ');

  const head0 = focusIndex === -1 ? null : headOf(rows, focusIndex);
  const kind = head0 === null ? null : messageKind(rows, head0);

  const notes = (
    <div className="flex flex-none flex-col gap-1">
      {problem !== null && <p className="text-red">{problem}</p>}
      {problem === null && change.from === null && <p className="text-faint">{unchanged}</p>}
      {change.from !== null && (
        <p className="text-muted">
          {[change.rewritten > 0 ? `${plural(change.rewritten, 'commit')} get${change.rewritten === 1 ? 's' : ''} a new ID.` : null, change.joined > 0 ? `${plural(change.joined, 'commit')} join${change.joined === 1 ? 's' : ''} the commit below.` : null, change.dropped > 0 ? `${plural(change.dropped, 'commit')} ${change.dropped === 1 ? 'is' : 'are'} removed.` : null]
            .filter((part) => part !== null)
            .join(' ')}
        </p>
      )}
      {change.pushed.length > 0 && (
        <p data-testid="rebase-pushed" className="text-acc2">
          {change.pushed.length === 1 ? '1 of these commits is' : `${change.pushed.length} of these commits are`} on {remote}. The branch then needs a force push.
        </p>
      )}
      {loaded.merges > 0 && <p className="text-acc2">The range has {plural(loaded.merges, 'merge commit')}. The rebase leaves them out and makes the history straight.</p>}
    </div>
  );

  return (
    <GitDialog
      api={api}
      repo={repo}
      title={`Interactive rebase of ${name}`}
      command={command}
      confirm="Rebase"
      busyText="Interactive rebase…"
      off={problem ?? (change.from === null ? unchanged : null)}
      sessions
      wide
      onRun={run}
      onClose={onClose}
      onCancel={() => void cancel()}
    >
      <p className="text-muted">
        {loaded.onto === null ? 'From the first commit.' : `Onto ${loaded.onto.slice(0, 7)}.`} The newest commit is at the top. {phone ? 'Tap a commit to set its action or to move it.' : 'Drag a row, or press Alt+Up and Alt+Down, to move it. P, R, E, S, F, and D set the action of the selected rows.'}
      </p>
      {phone ? <><RebaseRows api={api} repo={repo} rows={rows} remote={remote} from={change.from} setRows={setRows} />{notes}</> : <div className="flex h-[min(46vh_+_31px,80vh_-_212px)] min-h-[251px] flex-col gap-3"><Split api={api} pane={listPane} row divider={false} className="flex-1" firstClass="pr-1.5" secondClass="pl-1.5" first={
        <div
          ref={list}
          role="listbox"
          aria-label="Commits of the rebase"
          aria-multiselectable="true"
          tabIndex={0}
          data-rebase-list=""
          data-testid="rebase-list"
          onKeyDown={onKey}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropAt(null);
          }}
          onDrop={drop}
          className="min-h-0 flex-1 overflow-y-auto rounded-[3px] border border-line outline-none focus-visible:border-acc"
        >
          {shown.map((row, index) => {
            const at = rows.length - 1 - index;
            const isSelected = selected.has(row.sha);
            const changed = change.from !== null && at >= change.from;
            return (
              <div
                key={row.sha}
                role="option"
                aria-selected={isSelected}
                data-sha={row.sha}
                data-testid="rebase-row"
                draggable
                onDragStart={(event) => dragStart(event, row.sha)}
                onDragOver={(event) => dragOver(event, index)}
                onDragEnd={() => setDropAt(null)}
                onClick={(event: MouseEvent) => choose(row.sha, event)}
                className={`relative flex h-8 cursor-default items-center gap-2 pr-2 pl-1 ${isSelected ? 'bg-tint' : 'hover:bg-hover'}`}
              >
                {dropAt === index && <span className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-acc" />}
                {dropAt === index + 1 && index === shown.length - 1 && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-acc" />}
                {focus === row.sha && <span className="absolute inset-y-0 left-0 w-[2px] bg-acc" />}
                <span aria-hidden="true" title="Drag to move" className="flex-none cursor-grab px-0.5 text-faint">
                  ⋮⋮
                </span>
                <api.Select
                  label={`Action of ${row.sha.slice(0, 7)}`}
                  value={row.action}
                  options={actionNames.map(([value, label]) => ({ value, label }))}
                  shown={<span className={actionLooks[row.action]}>{actionNames.find(([value]) => value === row.action)?.[1]}</span>}
                  onChange={(value) => setRows((current) => setAction(current, isSelected ? selected : new Set([row.sha]), value))}
                  className="w-[84px] flex-none"
                />
                <span className="flex-none font-mono text-sm text-faint">{row.sha.slice(0, 7)}</span>
                <span className={`min-w-0 flex-1 truncate ${row.action === 'drop' ? 'text-faint line-through' : joins(row.action) ? 'text-muted' : 'text-text'}`}>
                  {joins(row.action) && <span title="Joins the commit below">↓ </span>}
                  {row.action === 'reword' && row.message !== null ? (row.message.split('\n')[0] ?? '') : row.subject}
                </span>
                {row.pushed && (
                  <span title={`On ${remote}`} className={`flex-none text-xs ${changed ? 'text-acc2' : 'text-faint'}`}>
                    pushed
                  </span>
                )}
                {changed && row.action !== 'drop' && !joins(row.action) && (
                  <span title="This commit gets a new ID" className="flex-none text-xs text-faint">
                    new ID
                  </span>
                )}
              </div>
            );
          })}
        </div>
      } second={
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {focusRow !== undefined && (
            <>
              <p className="flex-none text-sm text-muted">
                <span className="font-mono">{focusRow.sha.slice(0, 7)}</span> · {focusRow.author} · {shortDate(focusRow.time)}
              </p>
              {kind !== null && head0 !== null ? (
                <label className="flex flex-none flex-col gap-1">
                  <span className="text-muted">{kind === 'squash' ? `The joined message of ${rows[head0]?.sha.slice(0, 7) ?? ''}` : 'The new message'}</span>
                  <textarea
                    aria-label={kind === 'squash' ? 'The joined message' : 'The new message'}
                    data-testid="rebase-message"
                    className="field h-32 resize-y font-mono text-sm"
                    spellCheck
                    value={messageOf(rows, head0)}
                    onChange={(event) => setMessage(head0, event.target.value)}
                  />
                </label>
              ) : (
                <pre className="max-h-28 flex-none overflow-auto rounded-[3px] bg-well p-2 font-mono text-sm whitespace-pre-wrap text-muted">{fullMessage(focusRow)}</pre>
              )}
              <CommitFiles key={focusRow.sha} api={api} repo={repo} sha={focusRow.sha} />
            </>
          )}
        </div>
      } />{notes}</div>}
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <api.Checkbox checked={backup} onChange={setBackup}>
          Make a backup branch first
        </api.Checkbox>
        <api.Checkbox checked={updateRefs} onChange={setUpdateRefs}>
          Update the branches on the way
        </api.Checkbox>
        {squashable && (
          <api.Checkbox checked={squashOn} onChange={toggleSquash}>
            Autosquash
          </api.Checkbox>
        )}
        {changes > 0 && (
          <api.Checkbox checked={autostash} onChange={setAutostash}>
            Stash and reapply local changes
          </api.Checkbox>
        )}
      </div>
    </GitDialog>
  );
}

const shownFiles = 300;

function CommitFiles({ api, repo, sha }: { api: GitUi; repo: string; sha: string }) {
  const [files, setFiles] = useState<{ list: Changed[]; total: number } | { error: string } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const options = useDiffOptions(api, 'details');
  useEffect(() => {
    let live = true;
    api.call('changedFiles', { repo, spec: { kind: 'commit', sha }, from: 0, count: shownFiles }).then(
      (answer) => {
        if (!live) return;
        setFiles({ list: answer.files, total: answer.total });
        setChosen(answer.files[0]?.path ?? null);
      },
      (error: unknown) => live && setFiles({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, sha]);
  if (files === null) return <api.Wait text="Loading the files…" />;
  if ('error' in files) return <p role="alert" className="text-red">{files.error}</p>;
  const file = files.list.find((item) => item.path === chosen);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <ul aria-label="Changed files" className="max-h-28 flex-none overflow-y-auto rounded-[3px] border border-line">
        {files.list.map((item) => (
          <li
            key={item.path}
            aria-selected={item.path === chosen}
            onClick={() => setChosen(item.path)}
            className={`flex cursor-default items-center gap-2 px-2 py-0.5 text-sm ${item.path === chosen ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
          >
            <StatusMark status={item.status} />
            <span className="min-w-0 truncate font-mono">{item.path}</span>
          </li>
        ))}
        {files.total > files.list.length && <li className="px-2 py-0.5 text-faint">and {files.total - files.list.length} more</li>}
        {files.list.length === 0 && <li className="px-2 py-0.5 text-faint">No changed files</li>}
      </ul>
      {file !== undefined && (
        <div className="min-h-0 rounded-[3px] border border-line">
          <FileDiffView api={api} repo={repo} spec={{ kind: 'commit', sha }} file={file} options={options} />
        </div>
      )}
    </div>
  );
}
