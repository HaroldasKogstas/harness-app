import { useRef, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import { commitMenu } from '../commit-menu.ts';
import { baseName, folderName } from '../FileList.tsx';
import { useJob } from '../history/views.ts';
import { resetFiles } from '../patch/actions.tsx';
import { commitHeight, CommitRow } from './CommitRow.tsx';
import { commitFirst, phoneMenu } from './menus.ts';
import { Bar, Empty, ErrorNote, openItem, Rows, Scroll } from './parts.tsx';
import { pop, push, useTop, type ScreenProps } from './stack.ts';

export function FileHistory({ region, screen }: ScreenProps<'history'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  const { path, from, lines, folder } = screen;
  const { job, error: startError, again } = useJob(api, () => api.call('history', { repo, path, from, lines: lines === null ? null : [lines[0], lines[1]] }), JSON.stringify([repo, path, from, lines]));
  const data = api.useData('historyRows', job);
  const rows = data?.rows ?? [];
  const done = data?.done ?? startError !== null;
  const error = startError ?? data?.error ?? null;
  const what = lines === null ? 'History' : lines[0] === lines[1] ? `Line ${lines[0]}` : `Lines ${lines[0]}–${lines[1]}`;
  const count = rows.length === 0 ? null : `${rows.length.toLocaleString('en-US')} ${rows.length === 1 ? 'commit' : 'commits'}`;
  const menuOf = (index: number, at: { x: number; y: number }): void => {
    const row = rows[index];
    if (row === undefined) return;
    const own: MenuEntry[] = folder
      ? []
      : [
          { id: 'blame', label: 'Blame This Version', run: () => push({ kind: 'blame', path: row.path, rev: row.sha }) },
          { id: 'reset-file', label: 'Reset the File to This Commit…', run: () => resetFiles(region, [row.path], row.sha) },
        ];
    openItem(api, row.subject, phoneMenu(api, [[{ id: 'whole', label: 'Show the Whole Commit', run: () => push({ kind: 'commit', target: { kind: 'commit', sha: row.sha } }) }, ...own], ...commitMenu(region, [row.sha])], commitFirst), at);
  };
  let body: ReactNode = null;
  if (error !== null && rows.length === 0)
    body = (
      <ErrorNote text={error}>
        <button type="button" className="btn btn-secondary" onClick={again}>
          Read again
        </button>
      </ErrorNote>
    );
  else if (rows.length === 0) body = done ? <Empty>No commit changed this path.</Empty> : <api.Wait text={`Reading the history of ${baseName(path)}…`} className="px-3 py-4 text-md" />;
  return (
    <div data-testid="phone-file-history" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar api={api} title={path === '' ? 'History' : baseName(path)} sub={[what, count, folderName(path)].filter(Boolean).join(' · ')} back={() => pop()} menu={folder ? [] : [[{ id: 'blame', label: 'Blame', run: () => push({ kind: 'blame', path, rev: from ?? 'HEAD' }) }]]} />
      <Scroll area={area} keep={`file-history:${repo}:${path}:${from ?? ''}:${lines?.join('-') ?? ''}`} ready={rows.length > 0} label={`History of ${path}`} className="border-t border-line">
        {body ?? (
          <>
            <Rows
              count={rows.length}
              heightOf={commitHeight}
              keyOf={(index) => rows[index]?.sha ?? String(index)}
              render={(index) => {
                const row = rows[index];
                if (row === undefined) return null;
                const open = (): void => (folder ? push({ kind: 'commit', target: { kind: 'commit', sha: row.sha } }) : push({ kind: 'file', target: { kind: 'commit', sha: row.sha }, path: row.path }));
                return <CommitRow api={api} commit={{ sha: row.sha, subject: row.subject, author: row.author, email: '', time: row.time }} {...(row.path !== path && !folder ? { note: row.path } : {})} onOpen={open} onMenu={(at) => menuOf(index, at)} />;
              }}
            />
            {!done && <api.Wait text="Reading more…" className="px-3 py-3 text-sm" />}
            {error !== null && <p className="px-3 py-3 text-sm text-red">{error}</p>}
          </>
        )}
      </Scroll>
    </div>
  );
}
