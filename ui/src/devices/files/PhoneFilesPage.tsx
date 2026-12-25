import { useCallback, useContext, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import type { DeviceView } from '@harness/protocol/devices';
import { stamp } from '@harness/protocol/when';
import { isRunning, nameOf, parentOf, type PhoneEntry, type PhoneFilesAction, type PhoneFilesAnswer, type PhoneFilesPageState, type PhoneStorage, type PhoneTransfer } from '@harness/protocol/phone-files';
import { bridge } from '../../bridge.ts';
import { Checkbox } from '../../controls.tsx';
import { formatSize } from '../../DeleteConfirm.tsx';
import { Dialog } from '../../Dialog.tsx';
import { Icon } from '../../icons.tsx';
import { ListSortsContext, SortHeader } from '../../sortable.tsx';
import { BusyButton, Wait } from '../../Wait.tsx';
import { DeviceIcon } from '../icons.tsx';
import { awayFrom, type DevicesState } from '../state.ts';
import { crumbsOf, filesSort, filesSortList, pickRange, sortedEntries, transferText, type PhoneFilesLink } from './state.ts';

const rowStep = 400;

const nearEnd = 600;

type Shown = { path: string | null; answer: PhoneFilesAnswer };

type Asked = { kind: 'folder' } | { kind: 'rename'; name: string } | { kind: 'delete'; entries: PhoneEntry[] };

const timeText = (time: number | null): string => (time === null || time <= 0 ? '' : stamp(time));

const stemLength = (name: string): number => (name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length);

const plural = (count: number, one: string, more: string): string => `${count} ${count === 1 ? one : more}`;

function NameDialog({ title, first, button, busyText, onName, onClose }: { title: string; first: string; button: string; busyText: string; onName(name: string): Promise<string | null>; onClose(): void }) {
  const [name, setName] = useState(first);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = name.trim() !== '' && name !== first;
  const save = async (): Promise<void> => {
    if (!ready || busy) return;
    setBusy(true);
    const error = await onName(name.trim());
    setBusy(false);
    if (error === null) onClose();
    else setProblem(error);
  };
  return (
    <Dialog
      title={title}
      small
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <BusyButton className="btn btn-primary" busy={busy} busyText={busyText} disabled={!ready} onClick={() => void save()}>
            {button}
          </BusyButton>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="flex flex-col gap-2"
      >
        <input aria-label="Name" value={name} maxLength={255} autoFocus spellCheck={false} readOnly={busy} onFocus={(event) => event.target.setSelectionRange(0, stemLength(first))} onChange={(event) => setName(event.target.value)} className="field w-full" />
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function DeleteDialog({ entries, phone, onDelete, onClose }: { entries: readonly PhoneEntry[]; phone: string; onDelete(): Promise<void>; onClose(): void }) {
  const folders = entries.filter((entry) => entry.folder).length;
  const files = entries.length - folders;
  const what = [files === 0 ? '' : plural(files, 'file', 'files'), folders === 0 ? '' : plural(folders, 'folder', 'folders')].filter(Boolean).join(' and ');
  return (
    <Dialog
      title={`Delete ${what} on ${phone}?`}
      small
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <BusyButton className="btn border-red text-red" busyText="Deleting…" onClick={() => onDelete().then(onClose)}>
            Delete {what}
          </BusyButton>
        </>
      }
    >
      <p className="max-h-32 overflow-y-auto font-mono text-sm break-all text-text">{entries.slice(0, 20).map((entry) => entry.name).join(', ')}{entries.length > 20 ? `, and ${entries.length - 20} more` : ''}</p>
      {folders > 0 && <p className="text-red">{folders === 1 ? 'The folder goes with all its contents.' : 'Each folder goes with all its contents.'}</p>}
      <p className="text-muted">The phone has no Recycle Bin for this. You cannot undo it.</p>
    </Dialog>
  );
}

function TransferRow({ transfer, place, onEnd }: { transfer: PhoneTransfer; place: string; onEnd(): void }) {
  const running = isRunning(transfer);
  const part = transfer.size === 0 ? (transfer.files === 0 ? 0 : transfer.filesDone / transfer.files) : transfer.sizeDone / transfer.size;
  return (
    <div data-testid="phone-transfer" data-state={transfer.state} className="flex flex-col gap-1.5 border-t border-line px-3 py-2 first:border-t-0">
      <div className="flex min-w-0 items-center gap-3">
        <span title={transfer.way === 'to-pc' ? 'To this PC' : 'To the phone'} className="text-faint">
          <Icon name="arrowDown" className={`size-3.5 ${transfer.way === 'to-pc' ? '' : 'rotate-180'}`} />
        </span>
        <span className="min-w-0 flex-1 truncate text-text" title={`${transfer.label} to ${transfer.place}`}>
          {transfer.label} <span className="text-faint">to {place}</span>
        </span>
        <span className={`flex-none text-sm tabular-nums ${transfer.state === 'failed' ? 'text-red' : transfer.state === 'done' ? 'text-green' : 'text-muted'}`}>{transferText(transfer)}</span>
        <button type="button" className="btn btn-secondary h-6 flex-none px-2 text-sm" onClick={onEnd}>
          {running ? 'Cancel' : 'Clear'}
        </button>
      </div>
      {running && (
        <span role="progressbar" aria-label={transfer.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="h-1 overflow-hidden rounded-full bg-well">
          <span className="block h-full rounded-full bg-acc" style={{ width: `${Math.min(100, part * 100)}%` }} />
        </span>
      )}
      {transfer.error !== null && (
        <p role="alert" className="text-sm text-red">
          {transfer.error}
        </p>
      )}
      {transfer.failed.length > 0 && (
        <details className="text-sm text-muted">
          <summary className="cursor-default">What was not copied</summary>
          <ul className="pt-1 font-mono text-xs">
            {transfer.failed.map((line, index) => (
              <li key={index} className="break-all">
                {line}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function PhoneFilesPlace({ state, page, files, onOpen, onReplace }: { state: DevicesState; page: PhoneFilesPageState | null; files: PhoneFilesLink; onOpen(device: string, path: string | null): void; onReplace(device: string, path: string | null): void }) {
  const go = useRef({ onOpen, onReplace });
  go.current = { onOpen, onReplace };
  const id = page?.device ?? '';
  const open = useCallback((path: string | null) => go.current.onOpen(id, path), [id]);
  const replace = useCallback((path: string | null) => go.current.onReplace(id, path), [id]);
  const away = awayFrom(state);
  const device = state.view?.devices.find((item) => item.deviceId === id && item.kind === 'phone' && item.state === 'trusted');
  if (away !== null) return <p className="p-6 text-muted">The files of a phone open only in the Harness window on {away}.</p>;
  if (state.view === null) return <Wait text="Reading the Devices…" className="p-6" />;
  if (page === null || device === undefined) return <p className="p-6 text-muted">This phone is not paired with this PC now.</p>;
  return <PhoneFilesPage key={id} device={device} path={page.path} files={files} onOpen={open} onReplace={replace} />;
}

export function PhoneFilesPage({ device, path, files, onOpen, onReplace }: { device: DeviceView; path: string | null; files: PhoneFilesLink; onOpen(path: string | null): void; onReplace(path: string | null): void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [storages, setStorages] = useState<readonly PhoneStorage[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [count, setCount] = useState(rowStep);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const turn = useRef(0);
  const sort = useContext(ListSortsContext).sorts[filesSortList] ?? filesSort;
  const { ask } = files;
  const deviceId = device.deviceId;
  const phone = device.name;
  const shell = bridge();

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    const answer = await ask(deviceId, path === null ? { kind: 'storages' } : { kind: 'list', path });
    if (turn.current !== mine) return;
    setLoading(false);
    setShown({ path, answer });
    if (answer.ok && 'storages' in answer) {
      setStorages(answer.storages);
      if (path === null && answer.storages.length === 1 && answer.storages[0] !== undefined) onReplace(answer.storages[0].path);
    }
  }, [ask, deviceId, path, onReplace]);
  useEffect(() => {
    setPicked(new Set());
    setAnchor(null);
    setCount(rowStep);
    setNotice(null);
    void load();
  }, [deviceId, path]);
  useEffect(() => {
    if (path === null || storages.length > 0) return;
    let live = true;
    void ask(deviceId, { kind: 'storages' }).then((answer) => live && answer.ok && 'storages' in answer && setStorages(answer.storages));
    return () => {
      live = false;
    };
  }, [ask, deviceId, path === null]);

  const answer = shown !== null && shown.path === path ? shown.answer : null;
  const fault = answer !== null && !answer.ok ? answer : null;
  const contact = `${device.online}:${device.files ?? ''}`;
  const lastContact = useRef(contact);
  useEffect(() => {
    if (lastContact.current === contact) return;
    lastContact.current = contact;
    if (fault !== null && fault.fault !== 'failed') void load();
  }, [contact, fault, load]);
  const here = files.transfers.filter((transfer) => transfer.device === deviceId);
  const landed = here.filter((transfer) => transfer.way === 'to-phone' && transfer.place === path && !isRunning(transfer)).length;
  const lastLanded = useRef(landed);
  useEffect(() => {
    if (landed > lastLanded.current) void load();
    lastLanded.current = landed;
  }, [landed, load]);

  const entries = useMemo(() => (answer?.ok === true && 'entries' in answer ? sortedEntries(answer.entries, sort) : []), [answer, sort.by, sort.direction]);
  const chosen = entries.filter((entry) => picked.has(entry.name));
  const folderFacts = answer?.ok === true && 'entries' in answer ? answer : null;
  const pathOf = (entry: PhoneEntry): string => `${path ?? ''}/${entry.name}`;

  const act = async (action: PhoneFilesAction): Promise<string | null> => {
    const result = await ask(deviceId, action);
    return result.ok ? null : result.error;
  };
  const change = async (action: PhoneFilesAction): Promise<string | null> => {
    const error = await act(action);
    if (error === null) await load();
    return error;
  };
  const copy = async (): Promise<void> => {
    const folder = (await shell?.pickFolder()) ?? null;
    if (folder === null) return;
    const error = await act({ kind: 'copy', folder, entries: chosen.map((entry) => ({ path: pathOf(entry), folder: entry.folder, size: entry.size, modified: entry.modified })) });
    if (error !== null) throw new Error(error);
    setPicked(new Set());
  };
  const send = async (list: readonly string[]): Promise<void> => {
    if (path === null || list.length === 0) return;
    const error = await act({ kind: 'send', folder: path, files: [...list] });
    if (error !== null) throw new Error(error);
  };
  const remove = async (list: readonly PhoneEntry[]): Promise<void> => {
    const result = await ask(deviceId, { kind: 'delete', paths: list.map(pathOf) });
    if (!result.ok) {
      void load();
      throw new Error(result.error);
    }
    setPicked(new Set());
    if ('text' in result) setNotice(result.text);
    await load();
  };
  const dragged = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files') && path !== null && folderFacts !== null;
  const drop = (event: DragEvent): void => {
    setOver(false);
    if (event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    const list = [...event.dataTransfer.files].map((file) => shell?.pathOf(file) ?? null);
    const known = list.filter((file) => file !== null);
    if (known.length < list.length) setNotice('This window cannot read the path of a dropped file. Use Send files.');
    void send(known).catch((error: unknown) => setNotice(error instanceof Error ? error.message : String(error)));
  };
  const click = (event: MouseEvent, entry: PhoneEntry): void => {
    const names = entries.map((item) => item.name);
    if (event.shiftKey) return setPicked(new Set(pickRange(names, anchor, entry.name)));
    setAnchor(entry.name);
    if (event.ctrlKey) return toggle(entry.name);
    setPicked(new Set([entry.name]));
  };
  const toggle = (name: string): void => setPicked((set) => (set.has(name) ? new Set([...set].filter((item) => item !== name)) : new Set([...set, name])));
  const crumbs = crumbsOf(phone, storages, path);
  const above = path === null || storages.some((storage) => storage.path === path) ? null : parentOf(path);
  const ready = path !== null && folderFacts !== null;
  const noShell = shell === undefined ? 'Only the Harness window can do this' : undefined;
  return (
    <div
      data-testid="phone-files"
      className={`flex min-h-0 flex-1 flex-col ${over ? 'outline-2 -outline-offset-4 outline-acc' : ''}`}
      onDragOver={(event) => {
        if (!dragged(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={drop}
    >
      <div className="flex flex-none flex-col gap-3 px-6 pt-5 pb-3">
        <div className="flex items-center gap-3">
          <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={deviceId} size={28} tile />
          <h1 className="min-w-0 truncate text-xl">Files of {phone}</h1>
          {folderFacts !== null && <span className="flex-none text-sm text-muted">{formatSize(folderFacts.free)} free</span>}
          <button type="button" aria-label="Refresh" title="Read this folder again" className="btn btn-plain ml-auto h-7 w-7 flex-none px-0" disabled={loading} onClick={() => void load()}>
            <Icon name="sync" />
          </button>
        </div>
        <nav aria-label="Folder on the phone" className="flex min-w-0 flex-wrap items-center gap-1 text-base">
          {crumbs.map((crumb, index) => (
            <span key={crumb.path ?? ''} className="flex min-w-0 items-center gap-1">
              {index > 0 && <Icon name="right" className="size-3 flex-none text-faint" />}
              {index === crumbs.length - 1 ? (
                <span aria-current="location" className="max-w-[320px] truncate px-1 text-text">
                  {crumb.name}
                </span>
              ) : (
                <button type="button" className="max-w-[240px] truncate rounded-[3px] px-1 text-muted hover:text-text" onClick={() => onOpen(index === 0 && storages.length === 1 ? (storages[0]?.path ?? null) : crumb.path)}>
                  {crumb.name}
                </button>
              )}
            </span>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-1.5">
          <BusyButton className="btn btn-secondary h-7 gap-1.5 px-3" title={noShell} disabled={!ready || chosen.length === 0 || shell === undefined} onClick={() => copy()}>
            <Icon name="update" className="size-3.5" /> Copy to this PC…
          </BusyButton>
          <BusyButton className="btn btn-secondary h-7 gap-1.5 px-3" title={noShell} disabled={!ready || shell === undefined} onClick={() => (shell === undefined ? undefined : shell.pickFiles().then((list) => send(list)))}>
            <Icon name="update" className="size-3.5 rotate-180" /> Send files…
          </BusyButton>
          <button type="button" className="btn btn-plain h-7 gap-1.5 px-2" disabled={!ready} onClick={() => setAsked({ kind: 'folder' })}>
            <Icon name="plus" className="size-3.5" /> New folder
          </button>
          <button type="button" className="btn btn-plain h-7 px-2" disabled={!ready || chosen.length !== 1} onClick={() => chosen[0] !== undefined && setAsked({ kind: 'rename', name: chosen[0].name })}>
            Rename
          </button>
          <button type="button" className="btn btn-plain h-7 px-2 hover:text-red" disabled={!ready || chosen.length === 0} onClick={() => setAsked({ kind: 'delete', entries: chosen })}>
            Delete
          </button>
          {ready && (
            <span data-testid="phone-count" className="ml-auto text-sm text-muted">
              {chosen.length > 0 ? `${plural(chosen.length, 'item', 'items')} picked, ${formatSize(chosen.reduce((sum, entry) => sum + entry.size, 0))}` : plural(entries.length, 'item', 'items')}
            </span>
          )}
        </div>
        {notice !== null && (
          <p role="alert" className="flex items-center gap-2 text-red">
            <span className="min-w-0 flex-1">{notice}</span>
            <button type="button" aria-label="Close the message" className="btn btn-plain h-6 w-6 px-0" onClick={() => setNotice(null)}>
              <Icon name="x" className="size-3" />
            </button>
          </p>
        )}
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-6 pb-4"
        onScroll={(event) => {
          const box = event.currentTarget;
          if (count < entries.length && box.scrollHeight - box.scrollTop - box.clientHeight < nearEnd) setCount((value) => value + rowStep);
        }}
      >
        {answer === null && loading && <Wait text={device.online ? 'Opening…' : 'Asking the phone. This can take half a minute.'} />}
        {fault !== null && (
          <div role="alert" data-testid="phone-fault" className="flex max-w-[70ch] flex-col items-start gap-3 rounded-[3px] border border-line2 bg-raised px-4 py-3">
            <p className="text-text">{fault.error}</p>
            <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => void load()}>
              Try again
            </button>
            {loading && <Wait text="Asking the phone…" />}
          </div>
        )}
        {answer?.ok === true && 'storages' in answer && answer.storages.length > 1 && (
          <div className="flex flex-col gap-2">
            {answer.storages.map((storage) => (
              <button key={storage.path} type="button" className="pane flex items-center gap-3 px-4 py-3 text-left hover-lift" onClick={() => onOpen(storage.path)}>
                <Icon name="folder" className="size-4 text-acc2" />
                <span className="min-w-0 flex-1 truncate text-text">{storage.name}</span>
                <span className="flex-none text-sm text-muted">
                  {formatSize(storage.free)} free of {formatSize(storage.total)}
                </span>
              </button>
            ))}
          </div>
        )}
        {folderFacts !== null && (
          <table className="w-full table-fixed text-base">
            <thead className="text-left text-sm text-muted">
              <tr>
                <th className="w-[32px] px-2">
                  <Checkbox label="Pick all" checked={entries.length > 0 && chosen.length === entries.length} disabled={entries.length === 0} onChange={(on) => setPicked(on ? new Set(entries.map((entry) => entry.name)) : new Set())} />
                </th>
                <SortHeader list={filesSortList} column="name" className="px-2 py-1 font-normal">
                  Name
                </SortHeader>
                <SortHeader list={filesSortList} column="size" first="desc" className="w-[110px] px-2 py-1 text-right font-normal">
                  Size
                </SortHeader>
                <SortHeader list={filesSortList} column="modified" first="desc" className="w-[190px] px-2 py-1 text-right font-normal">
                  Modified
                </SortHeader>
              </tr>
            </thead>
            <tbody>
              {above !== null && (
                <tr className="border-b border-line">
                  <td />
                  <td colSpan={3} className="px-2 py-1">
                    <button type="button" className="text-muted hover:text-text" onClick={() => onOpen(above)}>
                      Up to {storages.find((storage) => storage.path === above)?.name ?? nameOf(above)}
                    </button>
                  </td>
                </tr>
              )}
              {entries.slice(0, count).map((entry) => (
                <tr key={entry.name} data-testid="phone-entry" aria-selected={picked.has(entry.name)} onClick={(event) => click(event, entry)} onDoubleClick={() => entry.folder && onOpen(pathOf(entry))} className={`cursor-default border-b border-line select-none ${picked.has(entry.name) ? 'bg-active' : 'hover:bg-hover'}`}>
                  <td className="px-2" onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      label={`Pick ${entry.name}`}
                      checked={picked.has(entry.name)}
                      onChange={() => {
                        setAnchor(entry.name);
                        toggle(entry.name);
                      }}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon name={entry.folder ? 'folder' : 'file'} className={`size-3.5 flex-none ${entry.folder ? 'text-acc2' : 'text-faint'}`} />
                      {entry.folder ? (
                        <button
                          type="button"
                          title={entry.name}
                          className="min-w-0 truncate text-left text-text hover:underline"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpen(pathOf(entry));
                          }}
                        >
                          {entry.name}
                        </button>
                      ) : (
                        <span className="min-w-0 truncate" title={entry.name}>
                          {entry.name}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-2 text-right text-muted tabular-nums">{entry.folder ? '' : formatSize(entry.size)}</td>
                  <td className="truncate px-2 text-right text-muted tabular-nums">{timeText(entry.modified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {folderFacts !== null && entries.length === 0 && <p className="px-2 py-3 text-muted">This folder is empty. Drop files here to send them to the phone.</p>}
        {folderFacts !== null && folderFacts.unusable > 0 && <p className="px-2 py-2 text-acc2">{plural(folderFacts.unusable, 'item has', 'items have')} a name that the Harness cannot use, so the list does not show them.</p>}
        {folderFacts?.more === true && <p className="px-2 py-2 text-acc2">This folder has too many files. The list shows only a part of them.</p>}
      </div>
      {here.length > 0 && (
        <section aria-label="Transfers" className="max-h-[38%] flex-none overflow-y-auto border-t border-line2 bg-raised text-base">
          {here.map((transfer) => (
            <TransferRow key={transfer.id} transfer={transfer} place={transfer.way === 'to-pc' ? transfer.place : (crumbsOf(phone, storages, transfer.place).at(-1)?.name ?? '')} onEnd={() => files.end(transfer.id)} />
          ))}
        </section>
      )}
      {asked?.kind === 'folder' && path !== null && <NameDialog title="New folder" first="" button="Create" busyText="Creating…" onName={(name) => change({ kind: 'make-folder', folder: path, name })} onClose={() => setAsked(null)} />}
      {asked?.kind === 'rename' && path !== null && (
        <NameDialog
          title={`Rename ${asked.name}`}
          first={asked.name}
          button="Rename"
          busyText="Renaming…"
          onName={async (name) => {
            const error = await change({ kind: 'rename', path: `${path}/${asked.name}`, name });
            if (error === null) setPicked(new Set([name]));
            return error;
          }}
          onClose={() => setAsked(null)}
        />
      )}
      {asked?.kind === 'delete' && <DeleteDialog entries={asked.entries} phone={phone} onDelete={() => remove(asked.entries)} onClose={() => setAsked(null)} />}
    </div>
  );
}
