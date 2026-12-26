import { useState } from 'react';
import type { z } from '@harness/extension-api';
import type { ScanRow } from '../../shared.ts';
import { openDialog } from '../dialog/host.tsx';
import { waitTexts } from '../dialog/texts.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { Glyph, ListHead, menuAt, openItem, RowButton } from './parts.tsx';
import { firstView } from './stack.ts';

type Row = z.infer<typeof ScanRow>;

export type Scan = { data: { rows: readonly Row[]; done: boolean; error: string | null } | null | undefined; rescan(): Promise<void> };

function NameSheet({ api, row, onClose }: { api: GitUi; row: Row; onClose(): void }) {
  const [name, setName] = useState(row.name);
  const save = async (): Promise<void> => {
    await api.call('managerEdit', { path: row.path, name: name.trim() === '' ? null : name.trim() });
    onClose();
  };
  return (
    <api.Sheet
      label="Rename the repository"
      title="Rename the repository"
      onClose={onClose}
      footer={
        <api.BusyButton className="btn btn-primary" busyText="Saving…" onClick={save}>
          Rename
        </api.BusyButton>
      }
    >
      <div className="sheet-content">
        <input autoFocus aria-label="New name" className="field" enterKeyHint="done" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void save()} />
        <p className="text-sm text-muted">Only the name in the Harness changes. The folder keeps its name.</p>
      </div>
    </api.Sheet>
  );
}

export function Manager({ region, scan, onClose }: { region: RegionProps; scan: Scan; onClose(): void }) {
  const { api } = region;
  const { data, rescan } = scan;
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (data?.rows ?? []).filter((row) => words.every((word) => `${row.name} ${row.path}`.toLowerCase().includes(word)));
  const recent = words.length > 0 ? [] : rows.filter((row) => row.recent);
  const open = async (row: Row): Promise<void> => {
    if (busy !== null) return;
    setError(null);
    setBusy(row.path);
    const answer = await api.call('openRepo', { path: row.path, activate: true });
    setBusy(null);
    if ('error' in answer) return setError(answer.error);
    onClose();
    region.setPage({ repo: answer.repo, name: row.name, view: firstView(answer.repo, answer.dirty ?? true), commit: null, commits: [] });
  };
  const menu = (row: Row, at: { x: number; y: number }): void =>
    openItem(
      api,
      row.name,
      [
        [
          { id: 'open', label: 'Open', ...(row.valid ? {} : { off: 'This is not a git repository now.' }), run: () => open(row) },
          { id: 'rename', label: 'Rename…', run: () => void openDialog((close) => <NameSheet api={api} row={row} onClose={close} />) },
          { id: 'copy-path', label: 'Copy the Path', run: () => api.copy(row.path) },
        ],
        [{ id: 'remove', label: 'Remove from the List', run: () => api.call('managerEdit', { path: row.path, remove: true }) }],
      ],
      at,
    );
  const line = (row: Row) => (
    <div key={row.path} className="flex items-center border-b border-line pr-1">
      <button
        type="button"
        data-testid="phone-manager-row"
        onClick={(event) => (row.valid ? void open(row) : menu(row, menuAt(event)))}
        onContextMenu={(event) => {
          event.preventDefault();
          menu(row, menuAt(event));
        }}
        className="flex min-h-14 min-w-0 flex-1 flex-col justify-center py-1.5 pl-3 text-left active:bg-hover"
      >
        <span className="w-full truncate text-md text-text">{row.name}</span>
        <span className={`w-full truncate text-sm ${row.valid ? 'text-faint' : 'text-red'}`} dir={row.valid ? 'rtl' : undefined}>
          <bdi>{row.valid ? row.path : 'This is not a git repository now.'}</bdi>
        </span>
      </button>
      {busy === row.path ? (
        <span className="grid size-11 flex-none place-items-center">
          <api.Spinner className="size-4" />
        </span>
      ) : (
        <RowButton label={`Menu of ${row.name}`} onClick={(event) => menu(row, menuAt(event))}>
          <Glyph name="dots" />
        </RowButton>
      )}
    </div>
  );
  const scanning = data == null || !data.done;
  return (
    <api.Sheet full label="Repository manager" onClose={onClose}>
      <div className="flex items-center gap-1 pr-1 pb-2 pl-2">
        <label className="sheet-find min-w-0 flex-1">
          <SidebarIcon name="search" className="text-faint" />
          <input aria-label="Find a repository" placeholder="Find a repository" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        <RowButton label="Scan the folders again" off={scanning} onClick={() => void rescan()}>
          {scanning ? <api.Spinner className="size-4" /> : <Glyph name="sync" />}
        </RowButton>
      </div>
      {(error ?? data?.error ?? null) !== null && (
        <p role="alert" className="px-3 pb-2 text-md [overflow-wrap:anywhere] text-red">
          {error ?? data?.error}
        </p>
      )}
      {recent.length > 0 && <ListHead name="Recent" count={recent.length} />}
      {recent.map(line)}
      {rows.length > 0 && <ListHead name="All repositories" count={rows.length} />}
      {rows.map(line)}
      {scanning && <api.Wait text={waitTexts.scan} className="px-3 py-4 text-md" />}
      {!scanning && rows.length === 0 && <p className="px-3 py-4 text-md text-faint">{words.length > 0 ? 'No repository fits this text.' : 'No repository found.'}</p>}
      {!scanning && (
        <button
          type="button"
          onClick={() => {
            onClose();
            api.openSettings(api.name);
          }}
          className="flex min-h-12 w-full items-center px-3 text-left text-md text-acc2 active:bg-hover"
        >
          Pick the folders to scan
        </button>
      )}
    </api.Sheet>
  );
}
