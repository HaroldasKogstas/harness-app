import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { stamp } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { errorText, StatusMark, type Changed } from '../FileList.tsx';
import { actionLooks, actionNames, fullMessage, headOf, joins, messageKind, messageOf, setAction, shiftRows, typeMessage, type Action, type PlanRow } from '../rebase/plan.ts';
import { FileDiff } from './Diff.tsx';
import { Glyph } from './parts.tsx';

const effects: Record<Action, string> = {
  pick: 'The commit stays as it is.',
  reword: 'The commit stays, with a new message.',
  edit: 'The rebase stops here, so that you can change the commit.',
  squash: 'It joins the commit below. Both messages stay.',
  fixup: 'It joins the commit below. Its message goes away.',
  drop: 'The commit goes away.',
};

const filesMost = 300;

function CommitSheet({ api, repo, row, onClose }: { api: GitUi; repo: string; row: PlanRow; onClose(): void }) {
  const [files, setFiles] = useState<{ list: Changed[]; total: number } | { error: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.call('changedFiles', { repo, spec: { kind: 'commit', sha: row.sha }, from: 0, count: filesMost }).then(
      (answer) => {
        if (!live) return;
        setFiles({ list: answer.files, total: answer.total });
        if (answer.files.length === 1) setOpen(answer.files[0]?.path ?? null);
      },
      (error: unknown) => live && setFiles({ error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, row.sha]);
  return (
    <api.Sheet full label={`Commit ${row.sha.slice(0, 7)}`} onClose={onClose}>
      <p className="px-3 pt-1 text-md [overflow-wrap:anywhere] whitespace-pre-wrap text-text select-text">{fullMessage(row)}</p>
      <p className="border-b border-line px-3 pt-1 pb-3 text-sm text-faint">{`${row.author} · ${stamp(row.time)}`}</p>
      {files === null ? (
        <api.Wait text="Loading the files…" className="px-3 py-4 text-md" />
      ) : 'error' in files ? (
        <p role="alert" className="px-3 py-3 text-md text-red">
          {files.error}
        </p>
      ) : (
        <>
          {files.list.map((file) => (
            <div key={file.path} className="border-b border-line">
              <button type="button" aria-expanded={open === file.path} onClick={() => setOpen(open === file.path ? null : file.path)} className="flex min-h-12 w-full items-center gap-3 px-3 py-1.5 text-left active:bg-hover">
                <StatusMark status={file.status} />
                <span className="min-w-0 flex-1 text-md [overflow-wrap:anywhere] text-text">{file.path}</span>
                <Glyph name={open === file.path ? 'up' : 'down'} className="size-4 text-faint" />
              </button>
              {open === file.path && <FileDiff api={api} repo={repo} spec={{ kind: 'commit', sha: row.sha }} file={file} />}
            </div>
          ))}
          {files.total > files.list.length && <p className="px-3 py-3 text-md text-faint">{`and ${(files.total - files.list.length).toLocaleString('en-US')} more`}</p>}
          {files.list.length === 0 && <p className="px-3 py-3 text-md text-faint">No file changed.</p>}
        </>
      )}
    </api.Sheet>
  );
}

export function RebaseRows({ api, repo, rows, remote, from, setRows }: { api: GitUi; repo: string; rows: readonly PlanRow[]; remote: string; from: number | null; setRows(change: (rows: PlanRow[]) => PlanRow[]): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [commit, setCommit] = useState<PlanRow | null>(null);
  const moved = useRef<{ row: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const last = moved.current;
    moved.current = null;
    if (last !== null) last.row.closest('.sheet-scroll')?.scrollBy(0, last.row.getBoundingClientRect().top - last.top);
  }, [rows]);
  const move = (button: HTMLElement, sha: string, by: 1 | -1): void => {
    const row = button.closest('li');
    if (row !== null) moved.current = { row, top: row.getBoundingClientRect().top };
    setRows((current) => shiftRows(current, new Set([sha]), by));
  };
  const step = 'btn btn-secondary h-11 text-md';
  return (
    <>
      <ol aria-label="Commits of the rebase" data-testid="phone-rebase" className="-mx-4 border-t border-line">
        {rows
          .map((row, at) => {
            const head = headOf(rows, at);
            const kind = head === null ? null : messageKind(rows, head);
            const changed = from !== null && at >= from;
            const only = new Set([row.sha]);
            const subject = row.action === 'reword' && row.message !== null ? (row.message.split('\n')[0] ?? '') : row.subject;
            const notes = [row.sha.slice(0, 7), stamp(row.time), row.pushed ? `on ${remote}` : null, changed && row.action !== 'drop' && !joins(row.action) ? 'new ID' : null].filter((note) => note !== null);
            return (
              <li key={row.sha} data-testid="phone-rebase-row" data-sha={row.sha} className={`border-b border-line ${open === row.sha ? 'bg-raised' : ''}`}>
                <button type="button" aria-expanded={open === row.sha} onClick={() => setOpen(open === row.sha ? null : row.sha)} className="flex min-h-14 w-full items-center gap-3 px-3 py-1.5 text-left active:bg-hover">
                  <span className={`w-14 flex-none text-md font-semibold ${actionLooks[row.action]}`}>{actionNames.find(([value]) => value === row.action)?.[1]}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate text-md ${row.action === 'drop' ? 'text-faint line-through' : joins(row.action) ? 'text-muted' : 'text-text'}`}>{subject}</span>
                    <span className={`truncate text-sm ${row.pushed && changed ? 'text-acc2' : 'text-faint'}`}>{notes.join(' · ')}</span>
                  </span>
                  <Glyph name={open === row.sha ? 'up' : 'down'} className="size-4 text-faint" />
                </button>
                {open === row.sha && (
                  <div className="flex flex-col gap-2 px-3 pb-3">
                    <div role="radiogroup" aria-label={`Action of ${row.sha.slice(0, 7)}`} className="grid grid-cols-3 gap-2">
                      {actionNames.map(([action, name]) => (
                        <button key={action} type="button" role="radio" aria-checked={row.action === action} onClick={() => setRows((current) => setAction(current, only, action))} className={`h-11 rounded-lg border text-md active:bg-hover ${row.action === action ? `border-acc bg-tint font-semibold ${actionLooks[action]}` : 'border-line2 text-text'}`}>
                          {name}
                        </button>
                      ))}
                    </div>
                    <p className="text-sm text-muted">{effects[row.action]}</p>
                    {kind !== null && head !== null && (
                      <label className="flex flex-col gap-1">
                        <span className="text-sm text-muted">{kind === 'squash' ? `The joined message of ${rows[head]?.sha.slice(0, 7) ?? ''}` : 'The new message'}</span>
                        <textarea data-testid="rebase-message" className="field h-32 resize-y" spellCheck value={messageOf(rows, head)} onChange={(event) => setRows((current) => typeMessage(current, head, event.target.value))} />
                      </label>
                    )}
                    <div className="flex gap-2">
                      <button type="button" data-repeat aria-label="Move up" disabled={at === rows.length - 1} onClick={(event) => move(event.currentTarget, row.sha, 1)} className={`${step} w-14`}>
                        <Glyph name="up" />
                      </button>
                      <button type="button" data-repeat aria-label="Move down" disabled={at === 0} onClick={(event) => move(event.currentTarget, row.sha, -1)} className={`${step} w-14`}>
                        <Glyph name="down" />
                      </button>
                      <button type="button" onClick={() => setCommit(row)} className={`${step} flex-1`}>
                        Show the commit
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })
          .reverse()}
      </ol>
      {commit !== null && <CommitSheet api={api} repo={repo} row={commit} onClose={() => setCommit(null)} />}
    </>
  );
}
