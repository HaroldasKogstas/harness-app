import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { z } from '@harness/extension-api';
import type { ScanRow } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { Manager, type Scan } from '../phone/Manager.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';

type Row = z.infer<typeof ScanRow>;

let lastJob: string | null = null;

function useScan(api: GitUi): Scan {
  const [job, setJob] = useState<string | null>(lastJob);
  const data = api.useData('scanRows', job ?? 'none');
  const asked = useRef<string | null | undefined>(undefined);
  const rescan = async (): Promise<void> => {
    const answer = await api.call('scan', {});
    lastJob = answer.job;
    setJob(answer.job);
  };
  useEffect(() => {
    if (data !== null || asked.current === job) return;
    asked.current = job;
    void rescan();
  }, [job, data]);
  return { data, rescan };
}

function ManagerDialog({ region, scan, onClose }: { region: RegionProps; scan: Scan; onClose(): void }) {
  const { api } = region;
  const { data, rescan } = scan;
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  api.usePopup(renaming === null ? null : () => setRenaming(null), () => [list.current]);

  useEffect(() => {
    list.current?.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (data?.rows ?? []).filter((row) => words.every((word) => `${row.name} ${row.path}`.toLowerCase().includes(word)));
  const recent = rows.filter((row) => row.recent);
  const keyOf = (part: 'recent' | 'all', row: Row): string => `${part}:${row.path}`;
  const ordered = [...recent.map((row) => ({ key: keyOf('recent', row), row })), ...rows.map((row) => ({ key: keyOf('all', row), row }))];
  const current = ordered.find((item) => item.key === selected)?.row ?? null;

  const open = async (row: Row | null): Promise<void> => {
    if (row === null) return;
    setError(null);
    const answer = await api.call('openRepo', { path: row.path, activate: true });
    if ('error' in answer) {
      setError(answer.error);
      return;
    }
    onClose();
    region.setPage({ repo: answer.repo, name: row.name, view: region.page.view === 'open' ? 'commits' : region.page.view, commit: null });
  };

  const remove = async (row: Row | null): Promise<void> => {
    if (row === null) return;
    const at = ordered.findIndex((item) => item.key === selected);
    await api.call('managerEdit', { path: row.path, remove: true });
    setSelected(ordered.slice(at + 1).find((item) => item.row.path !== row.path)?.key ?? null);
  };

  const rename = async (): Promise<void> => {
    if (renaming === null) return;
    await api.call('managerEdit', { path: renaming.path, name: renaming.name.trim() === '' ? null : renaming.name.trim() });
    setRenaming(null);
    list.current?.focus();
  };

  const onKey = (event: KeyboardEvent<HTMLElement>): void => {
    if (renaming !== null) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const at = ordered.findIndex((item) => item.key === selected);
      const next = ordered[Math.max(0, Math.min(ordered.length - 1, at + step))];
      if (next !== undefined) setSelected(next.key);
      return;
    }
    if (event.key === 'Enter') void open(current);
    else if (event.key === 'F2' && current !== null) setRenaming({ path: current.path, name: current.name });
    else if (event.key === 'Delete') void remove(current);
    else return;
    event.preventDefault();
  };

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') onKey(event);
    else if (event.key === 'Enter') void open(current ?? ordered[0]?.row ?? null);
  };

  const rowView = (row: Row, part: 'recent' | 'all') => {
    const picked = keyOf(part, row) === selected;
    return (
      <div
        key={keyOf(part, row)}
        role="option"
        aria-selected={picked}
        title={row.valid ? row.path : `${row.path}\nThis is not a git repository now.`}
        onClick={() => setSelected(keyOf(part, row))}
        onDoubleClick={() => void open(row)}
        className={`flex h-7 cursor-default items-center gap-2 rounded-[3px] px-2 ${picked ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
      >
        {row.valid ? (
          <SidebarIcon name="folder" className="size-3.5 flex-none text-faint" />
        ) : (
          <span aria-label="Not a valid repository" role="img" className="flex-none text-red">
            <SidebarIcon name="warning" className="size-3.5" />
          </span>
        )}
        {picked && renaming?.path === row.path ? (
          <input
            autoFocus
            aria-label="New name"
            className="field h-6 w-[200px] flex-none"
            value={renaming.name}
            onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') void rename();
              if (event.key === 'Escape') {
                event.preventDefault();
                setRenaming(null);
              }
            }}
          />
        ) : (
          <span className="w-[200px] flex-none truncate text-text">{row.name}</span>
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint">{row.path}</span>
      </div>
    );
  };

  return (
    <api.Dialog
      title="Repository manager"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary mr-auto" disabled={current === null} title="Remove from the list (Delete). The folder stays." onClick={() => void remove(current)}>
            Remove from the list
          </button>
          <button type="button" className="btn btn-secondary" disabled={current === null} title="Rename (F2)" onClick={() => current !== null && setRenaming({ path: current.path, name: current.name })}>
            Rename
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <api.BusyButton className="btn btn-primary" disabled={current === null || !current.valid} busyText="Opening…" onClick={() => open(current)}>
            Open
          </api.BusyButton>
        </>
      }
    >
      <div className="flex items-center gap-2">
        <input autoFocus aria-label="Filter the repositories" placeholder="Filter" className="field h-7 min-w-0 flex-1" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={onFilterKey} />
        <api.BusyButton className="btn btn-secondary" busy={data != null && !data.done} busyText="Scanning…" onClick={rescan}>
          Rescan
        </api.BusyButton>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            onClose();
            api.openSettings(api.name);
          }}
        >
          Folders to scan…
        </button>
      </div>
      <div ref={list} role="listbox" aria-label="Repositories" tabIndex={0} data-own-keys="" onKeyDown={onKey} className="h-[380px] min-h-0 overflow-y-auto rounded-[3px] border border-line p-1 outline-none focus-visible:border-acc">
        {data == null && <api.Wait text={waitTexts.scan} className="px-2 py-1" />}
        {recent.length > 0 && <p className="type-module-title px-2 pt-1 pb-1 text-faint">Recent</p>}
        {recent.map((row) => rowView(row, 'recent'))}
        {data != null && <p className="type-module-title px-2 pt-2 pb-1 text-faint">Repositories ({rows.length})</p>}
        {rows.map((row) => rowView(row, 'all'))}
        {data != null && !data.done && <api.Wait text={waitTexts.scan} className="px-2 py-1" />}
        {data?.done === true && rows.length === 0 && <p className="px-2 py-1 text-faint">{words.length > 0 ? 'No repository matches the filter.' : 'No repository found. Pick the folders to scan with the button above.'}</p>}
      </div>
      {(error ?? data?.error ?? null) !== null && (
        <p role="alert" className="text-red">
          {error ?? data?.error}
        </p>
      )}
    </api.Dialog>
  );
}

function RepoManager({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const scan = useScan(region.api);
  return region.api.usePhone() ? <Manager region={region} scan={scan} onClose={onClose} /> : <ManagerDialog region={region} scan={scan} onClose={onClose} />;
}

export function openRepoManager(region: RegionProps): void {
  openDialog((close) => <RepoManager region={region} onClose={close} />);
}
