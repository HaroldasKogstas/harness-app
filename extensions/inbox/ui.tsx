import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { defineUi, type OpenAt, type PageProps, type SelectOption } from '@harness/extension-api';
import { catchUpMs, createAlertQueue, notifies, soundDecision } from './alerts.ts';
import { audioTypes, blockKinds, chipNames, chips, defaultFilters, Filters, kindNames, muteForever, shared, soundKinds, type Alert, type AlertResult, type BuiltInSound, type Kind, type List, type Row, type SoundKind } from './shared.ts';

const kindViews: Record<Kind, { glyph: string; color: string }> = {
  permission: { glyph: '!', color: 'text-acc' },
  question: { glyph: '?', color: 'text-acc' },
  plan: { glyph: '≡', color: 'text-acc2' },
  finished: { glyph: '✓', color: 'text-green' },
  error: { glyph: '✕', color: 'text-red' },
  prompt: { glyph: '›', color: 'text-faint' },
  limit: { glyph: '◔', color: 'text-red' },
  forecast: { glyph: '◔', color: 'text-faint' },
  harness: { glyph: '◆', color: 'text-muted' },
};

const eventColumns = [
  { id: 'time', name: 'Time', first: 'desc' as const },
  { id: 'session', name: 'Session' },
  { id: 'project', name: 'Project' },
  { id: 'kind', name: 'Kind' },
];

const pageSize = 200;
const dayMs = 24 * 60 * 60 * 1000;

const timeOf = (at: number): string => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

const dateOf = (at: number): string => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });

const dayStart = (at: number): number => new Date(new Date(at).toDateString()).getTime();

export function dayLabel(at: number, now: number): string {
  const day = dayStart(at);
  if (day === dayStart(now)) return 'Today';
  if (day === dayStart(dayStart(now) - dayMs / 2)) return 'Yesterday';
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}

export function openAt(row: Pick<Row, 'kind' | 'open' | 'target'>): OpenAt | undefined {
  if (row.open && blockKinds.includes(row.kind) && row.kind !== 'error') return { kind: 'card' };
  if (row.target === null) return row.kind === 'error' ? { kind: 'card' } : undefined;
  if (row.kind === 'finished') return { kind: 'turn', uuid: row.target };
  if (row.kind === 'prompt') return { kind: 'prompt', uuid: row.target };
  if (row.kind === 'error') return { kind: 'notice', uuid: row.target };
  return { kind: 'tool', toolUseId: row.target };
}

const filtersOf = (state: unknown): Filters | null => {
  const parsed = Filters.safeParse(state);
  return parsed.success ? parsed.data : null;
};

const randomPick = ':random';

const choosePick = ':choose';

const fileName = (file: string): string => file.split(/[\\/]/).pop() ?? file;

function randomDetail(files: readonly string[], builtIn: readonly BuiltInSound[]): string {
  if (files.length === 0) return 'No files';
  const shipped = files.every((file) => builtIn.some((sound) => sound.file === file));
  return shipped ? `${files.length} built-in ${files.length === 1 ? 'sound' : 'sounds'}` : `${files.length} ${files.length === 1 ? 'file' : 'files'}`;
}

export default defineUi(shared, (api) => {
  function openPlace(place: string): void {
    if (/^https?:\/\//.test(place)) window.open(place, '_blank');
    else if (place === 'builds' || place === 'updates') api.openSettings(place);
    else if (place === 'settings') api.openPage('settings');
    else api.openPath(place);
  }

  function open(row: Row, newTab: boolean): void {
    if (row.sessionId === null) {
      if (row.kind === 'harness') {
        if (row.target !== null) openPlace(row.target);
        return;
      }
      void api.call('markEvent', { id: row.id, read: true });
      void api.runCommand('stats.open');
      return;
    }
    const at = openAt(row);
    api.openSession(row.sessionId, at === undefined ? { newTab } : { newTab, at });
  }

  function EventRow({ row, inBlock, dated = false }: { row: Row; inBlock: boolean; dated?: boolean }) {
    const kind = kindViews[row.kind];
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
    api.usePopup(menu === null ? null : () => setMenu(null));
    const sessionId = row.sessionId;
    const mark = (event: MouseEvent, action: 'read' | 'unread' | 'completed'): Promise<unknown> => {
      event.stopPropagation();
      setMenu(null);
      if (sessionId === null) return api.call('markEvent', { id: row.id, read: action === 'read' });
      return api.call('mark', { sessionId, action });
    };
    const markable = sessionId !== null || row.kind === 'limit';
    return (
      <li
        data-testid="inbox-row"
        data-unread={row.unread}
        onClick={(event) => open(row, event.ctrlKey)}
        onMouseDown={(event) => event.button === 1 && event.preventDefault()}
        onAuxClick={(event) => {
          if (event.button === 1) open(row, true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (sessionId !== null) api.openSessionMenu(sessionId, { x: event.clientX, y: event.clientY });
          else if (row.kind === 'limit') setMenu({ x: event.clientX, y: event.clientY });
        }}
        className={`group flex cursor-default items-center gap-3 rounded-md px-3 py-2 hover:bg-hover ${row.unread ? 'font-semibold' : ''}`}
      >
        <span className="flex w-2 flex-none justify-center">{row.unread && <span data-testid="unread-dot" className="dot dot-unread" title="Unread" />}</span>
        <span role="img" aria-label={kindNames[row.kind]} className={`w-4 flex-none text-center font-mono ${kind.color}`}>
          {kind.glyph}
        </span>
        <span className={`${dated ? 'w-32 whitespace-nowrap' : 'w-12'} flex-none font-mono text-[11.5px] text-faint`}>{dated ? `${dateOf(row.at)} ${timeOf(row.at)}` : timeOf(row.at)}</span>
        <span className="flex w-40 min-w-0 flex-none flex-col leading-tight">
          <span className="truncate text-[11px] text-faint">{row.project?.name ?? ''}</span>
          <span className="truncate">{row.name}</span>
        </span>
        <span data-testid="inbox-text" className="min-w-0 flex-1 truncate">
          {row.text}
        </span>
        {row.moreUnread !== undefined && (
          <span data-testid="inbox-more" className="chip flex-none text-muted" title={`${row.moreUnread} more unread ${row.moreUnread === 1 ? 'event' : 'events'} of this Session`}>
            +{row.moreUnread}
          </span>
        )}
        {row.sessions.length > 0 && <span className="max-w-[30%] min-w-0 flex-none truncate text-muted">{row.sessions.join(', ')}</span>}
        {row.counts !== null && row.counts.files > 0 && row.target !== null && sessionId !== null && api.hasCommand('diff-review.open') && (
          <button
            type="button"
            data-testid="inbox-counts"
            className="flex-none text-acc2 hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              api.openSession(sessionId, { newTab: event.ctrlKey });
              void api.runCommand('diff-review.open', { sessionId, args: row.target ?? '' });
            }}
          >
            {`${row.counts.files} ${row.counts.files === 1 ? 'file' : 'files'} +${row.counts.added} −${row.counts.removed}`}
          </button>
        )}
        {row.outcome !== null && <span className="chip flex-none text-muted">{row.outcome}</span>}
        {markable && <span className="hidden flex-none gap-1 font-normal group-hover:flex">
          <api.BusyButton className="btn btn-secondary" onClick={(event) => mark(event, row.unread ? 'read' : 'unread')}>
            {row.unread ? 'Mark as read' : 'Mark as unread'}
          </api.BusyButton>
          {inBlock && (
            <api.BusyButton className="btn btn-secondary" onClick={(event) => mark(event, 'completed')}>
              Mark as completed
            </api.BusyButton>
          )}
        </span>}
        <span className="flex flex-none items-center gap-1">{row.state !== null && <api.StateDot state={row.state} />}</span>
        {menu !== null && (
          <ul role="menu" aria-label="Limit menu" style={{ left: menu.x, top: menu.y }} className="pane unzoom fixed z-50 p-1 font-normal" onMouseLeave={() => setMenu(null)}>
            <li role="menuitem" tabIndex={-1} className="cursor-default rounded px-3 py-1 hover:bg-hover" onClick={(event) => void mark(event, row.unread ? 'read' : 'unread')}>
              {row.unread ? 'Mark as read' : 'Mark as unread'}
            </li>
          </ul>
        )}
      </li>
    );
  }

  function DayList({ rows, flat }: { rows: readonly Row[]; flat: boolean }) {
    const [now] = useState(Date.now);
    if (flat)
      return (
        <ul aria-label="Events" className="flex flex-col">
          {rows.map((row) => (
            <EventRow key={row.id} row={row} inBlock={false} dated />
          ))}
        </ul>
      );
    const days: Array<{ label: string; rows: Row[] }> = [];
    for (const row of rows) {
      const label = dayLabel(row.at, now);
      if (days.at(-1)?.label === label) days.at(-1)?.rows.push(row);
      else days.push({ label, rows: [row] });
    }
    return (
      <ul aria-label="Events" className="flex flex-col">
        {days.map((day) => (
          <li key={day.label} className="flex flex-col">
            <h3 data-testid="day-line" className="type-module-title px-3 pt-3 pb-1">
              {day.label}
            </h3>
            <ul className="flex flex-col">
              {day.rows.map((row) => (
                <EventRow key={row.id} row={row} inBlock={false} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }

  function InboxPage({ state, setState }: PageProps) {
    const last = api.useData('last');
    const changes = api.useData('changes');
    const filters = filtersOf(state) ?? last ?? defaultFilters;
    const [limit, setLimit] = useState(pageSize);
    const [list, setList] = useState<List | null>(null);
    const [answered, setAnswered] = useState<{ key: string; limit: number } | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const projectBox = useRef<HTMLSpanElement>(null);
    const searchBox = api.useSearchBox();
    const sort = api.useListSort('inbox.events');
    const key = JSON.stringify([filters, sort]);

    useEffect(() => {
      searchBox({ focus: () => projectBox.current?.querySelector('button')?.focus() });
      return () => searchBox(null);
    }, []);

    useEffect(() => {
      let current = true;
      api.call('list', { filters, limit, sort }).then(
        (next) => {
          if (!current) return;
          setProblem(null);
          setList(next);
          setAnswered({ key, limit });
        },
        (error: unknown) => {
          if (!current) return;
          setProblem(`The events could not be read: ${error instanceof Error ? error.message : String(error)}`);
          setList((old) => old ?? { waiting: [], list: [], more: false, projects: [] });
          setAnswered({ key, limit });
        },
      );
      return () => {
        current = false;
      };
    }, [key, limit, changes]);

    const change = (next: Partial<Filters>): void => {
      const value = { ...filters, ...next };
      setState(value);
      setLimit(pageSize);
      void api.call('remember', value);
    };

    return (
      <div
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6"
        onScroll={(event) => {
          const element = event.currentTarget;
          if (list?.more === true && element.scrollHeight - element.scrollTop - element.clientHeight < 400 && list.list.length >= limit) setLimit(limit + pageSize);
        }}
      >
        <h1 className="text-xl">Inbox</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Filters" className="flex gap-1.5">
            {chips.map((chip) => (
              <button key={chip} type="button" aria-pressed={filters.chip === chip} onClick={() => change({ chip })} className={`chip ${filters.chip === chip ? 'text-text' : 'text-faint'}`}>
                {chipNames[chip]}
              </button>
            ))}
          </div>
          <api.Checkbox checked={filters.unread} onChange={(unread) => change({ unread })} className="text-muted">
            Unread only
          </api.Checkbox>
          <span ref={projectBox}>
            <api.ProjectFilter projects={list?.projects ?? []} off={filters.offProjects} none={filters.noProjects} onChange={(offProjects, noProjects) => change({ offProjects, noProjects })} />
          </span>
          <api.SortMenu list="inbox.events" own={{ by: 'time', direction: 'desc' }} columns={eventColumns} className="ml-auto" />
          <api.BusyButton busyText="Marking…" className="btn btn-secondary" onClick={() => api.call('markAll', {})}>
            Mark all as read
          </api.BusyButton>
          <MuteButton />
        </div>
        {problem !== null && (
          <p role="alert" className="text-red">
            {problem}
          </p>
        )}
        {list === null || answered?.key !== key ? <api.Wait text="Reading the events…" /> : null}
        {list !== null && list.waiting.length > 0 && (
          <section aria-label="Waiting for you" className="pane flex flex-col gap-1 p-2">
            <h2 className="type-module-title px-3 py-1">Waiting for you</h2>
            <ul className="flex flex-col">
              {list.waiting.map((row) => (
                <EventRow key={row.id} row={row} inBlock />
              ))}
            </ul>
          </section>
        )}
        {list !== null && filters.chip !== 'needs-you' && <DayList rows={list.list} flat={sort !== null && sort.by !== 'time'} />}
        {list !== null && answered?.key === key && answered.limit !== limit ? <api.Wait text="Reading more events…" /> : null}
        {list !== null && answered?.key === key && problem === null && list.waiting.length === 0 && list.list.length === 0 && <p className="text-muted">No events.</p>}
      </div>
    );
  }

  const unreadFilters: Filters = { ...defaultFilters, unread: true };

  function PreviewRow({ row, onClose }: { row: Row; onClose(): void }) {
    const kind = kindViews[row.kind];
    const sessionId = row.sessionId;
    const markRead = (): Promise<unknown> => (sessionId === null ? api.call('markEvent', { id: row.id, read: true }) : api.call('mark', { sessionId, action: 'read' }));
    return (
      <li data-testid="inbox-preview-row" className="flex min-w-0 items-center gap-2 rounded-[3px] px-2 py-1.5 hover:bg-hover">
        <button
          type="button"
          onClick={(event) => {
            onClose();
            open(row, event.ctrlKey);
            if (sessionId !== null) void markRead();
          }}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span role="img" aria-label={kindNames[row.kind]} className={`w-4 flex-none text-center font-mono ${kind.color}`}>
            {kind.glyph}
          </span>
          <span className="flex w-44 min-w-0 flex-none flex-col leading-tight">
            <span className="truncate text-[11px] text-faint">{row.project?.name ?? ''}</span>
            <span className="truncate text-text">{row.name}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="font-mono text-[11px] text-faint">{timeOf(row.at)}</span>
            <span data-testid="inbox-text" className="truncate text-muted">
              {row.text}
            </span>
          </span>
          {row.moreUnread !== undefined && <span className="chip flex-none text-muted">+{row.moreUnread}</span>}
        </button>
        <api.BusyButton title="Mark as read" className="btn btn-secondary h-7 flex-none px-2 text-[12px]" onClick={markRead}>
          Mark as read
        </api.BusyButton>
      </li>
    );
  }

  function Preview({ onClose }: { onClose(): void }) {
    const changes = api.useData('changes');
    const [list, setList] = useState<List | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
      let current = true;
      api.call('list', { filters: unreadFilters, limit: pageSize }).then(
        (next) => {
          if (!current) return;
          setProblem(null);
          setList(next);
        },
        (error: unknown) => current && setProblem(`The events could not be read: ${error instanceof Error ? error.message : String(error)}`),
      );
      return () => {
        current = false;
      };
    }, [changes]);
    const rows = list === null ? [] : [...list.waiting, ...list.list];
    return (
      <div className="flex w-[540px] max-w-[90vw] min-h-0 flex-col">
        <h2 className="type-module-title px-3 pt-2.5 pb-1">New in the Inbox</h2>
        {list === null && problem === null && <api.Wait text="Reading the events…" className="px-3 py-2" />}
        {problem !== null && (
          <p role="alert" className="px-3 py-2 text-red">
            {problem}
          </p>
        )}
        {list !== null && rows.length === 0 && <p className="px-3 py-2 text-muted">Nothing new needs you.</p>}
        {rows.length > 0 && (
          <ul aria-label="Unread events" className="flex min-h-0 flex-col overflow-y-auto px-1">
            {rows.map((row) => (
              <PreviewRow key={row.id} row={row} onClose={onClose} />
            ))}
          </ul>
        )}
        <div className="flex items-center gap-1.5 border-t border-line px-2 py-2">
          {rows.length > 0 && (
            <api.BusyButton busyText="Marking…" className="btn btn-secondary" onClick={() => api.call('markAll', {})}>
              Mark all as read
            </api.BusyButton>
          )}
          <button
            type="button"
            className="btn btn-secondary ml-auto"
            onClick={() => {
              onClose();
              api.openPage(`${api.name}.main`);
            }}
          >
            Open the Inbox
          </button>
        </div>
      </div>
    );
  }

  function MuteButton() {
    const muted = api.useData('muted') ?? null;
    return (
      <api.BusyButton aria-pressed={muted !== null} className="btn btn-secondary" title={muted === null ? 'Mute the sounds until you turn them on' : muted >= muteForever ? 'Muted until you turn the sounds on' : `Muted until ${dateOf(muted)} ${timeOf(muted)}`} onClick={() => api.call('mute', { on: muted === null })}>
        Mute sounds
      </api.BusyButton>
    );
  }

  function openAlert(alert: Alert): void {
    if (alert.device !== undefined) {
      api.openRemote(alert.device, alert.sessionId);
      return;
    }
    if (alert.sessionId === null) {
      void api.call('markEvent', { id: alert.id, read: true });
      void api.runCommand('stats.open');
      return;
    }
    const at = openAt(alert);
    api.openSession(alert.sessionId, at === undefined ? {} : { at });
  }

  function MuteLink() {
    const muted = api.useData('muted') ?? null;
    const current = useRef(muted);
    current.current = muted;
    useEffect(() => {
      api.setMuted(muted);
    }, [muted]);
    useEffect(
      () =>
        api.onMuteToggle((request) => {
          if (request === 'toggle') void api.call('mute', { on: current.current === null });
          else if (request === 'off') void api.call('mute', { on: false });
          else void api.call('mute', { on: true, minutes: request.minutes });
        }),
      [],
    );
    return null;
  }

  function AlertPlayer() {
    const list = api.useData('alerts');
    const heard = api.useData('heard');
    const muted = api.useData('muted') ?? null;
    const viewing = api.useData('viewing');
    const folder = api.useSetting('soundFolder');
    const volume = api.useSetting('volume');
    const sounds = api.useSetting('sounds');
    const notifications = api.useSetting('notifications');
    const picks = api.useSetting('soundPicks');
    const settings = useRef({ folder, volume, sounds, notifications, picks, muted });
    settings.current = { folder, volume, sounds, notifications, picks, muted };
    const shown = useRef(new Map<string, Alert>());
    useEffect(
      () =>
        api.onNotificationClick((id) => {
          const alert = shown.current.get(id);
          shown.current.delete(id);
          if (alert !== undefined) openAlert(alert);
          else if (id === 'limits') {
            void api.call('readNewestLimit', {});
            void api.runCommand('stats.open');
          } else api.openSession(id, {});
        }),
      [],
    );
    useEffect(() => {
      for (const sessionId of viewing ?? []) {
        if (!shown.current.has(sessionId)) continue;
        shown.current.delete(sessionId);
        api.closeNotification(sessionId);
      }
    }, [viewing]);
    const done = useRef<number | null>(null);
    const run = useRef<string | null>(null);
    const queue = useMemo(
      () =>
        createAlertQueue({
          files: async (kind) => (await api.call('soundFiles', { folder: settings.current.folder ?? null, kind, pick: settings.current.picks?.[kind] ?? null })).files,
          play: (file) => api.playSound(file, (settings.current.volume ?? 100) / 100),
        }),
      [],
    );
    useEffect(() => {
      if (list === undefined || heard === undefined) return;
      const top = list.at(-1)?.seq ?? 0;
      const listRun = list.at(-1)?.run ?? run.current ?? heard.run;
      const catchUp = done.current === null;
      if (catchUp) {
        if (listRun !== heard.run) return;
        done.current = heard.seq;
      } else if (listRun !== run.current) done.current = 0;
      run.current = listRun;
      const report = (alert: Alert, result: AlertResult, file?: string): void => void api.call('alerted', { run: alert.run, seq: alert.seq, result, ...(file === undefined ? {} : { file }) }).catch(() => {});
      for (const alert of list) {
        if (alert.seq <= (done.current ?? 0)) continue;
        if (catchUp && alert.at < Date.now() - catchUpMs) {
          report(alert, 'stale');
          continue;
        }
        const muteNow = settings.current.muted !== null && settings.current.muted > Date.now();
        const result = soundDecision(alert, (kind) => settings.current.sounds?.[kind] !== false, muteNow);
        const queued = result === 'queued' && queue.enqueue(alert.kind, (played) => report(alert, played.result, played.file));
        report(alert, result === 'queued' && !queued ? 'merged' : result);
        if (notifies(alert, (kind) => settings.current.notifications?.[kind] !== false)) {
          const id = alert.device === undefined ? (alert.sessionId ?? 'limits') : `${alert.device}:${alert.sessionId ?? 'limits'}`;
          shown.current.set(id, alert);
          api.notify({ id, title: alert.project === null ? alert.name : `${alert.name} · ${alert.project}`, body: alert.text });
        }
      }
      done.current = Math.max(done.current ?? 0, top);
    }, [list, heard]);
    return null;
  }

  function KindRow({ kind }: { kind: SoundKind }) {
    const folder = api.useSetting('soundFolder') ?? null;
    const sounds = api.useSetting('sounds');
    const notifications = api.useSetting('notifications');
    const picks = api.useSetting('soundPicks');
    const volume = api.useSetting('volume') ?? 100;
    const pick = picks?.[kind] ?? null;
    const [choices, setChoices] = useState<{ builtIn: BuiltInSound[]; files: string[]; random: string[]; picked: { files: string[]; missing: boolean } } | null>(null);
    useEffect(() => {
      api.call('soundChoices', { folder, kind, pick }).then(setChoices, () => setChoices({ builtIn: [], files: [], random: [], picked: { files: [], missing: false } }));
    }, [folder, kind, pick]);
    const setPick = (next: string | null): void => {
      const others = Object.fromEntries(Object.entries(picks ?? {}).filter(([name]) => name !== kind));
      const value = next === null ? others : { ...others, [kind]: next };
      api.setSetting('soundPicks', Object.keys(value).length === 0 ? undefined : value);
    };
    const choose = (): void => void api.openDialog({ filters: [{ name: 'Audio files', extensions: [...audioTypes] }] }).then((file) => file !== null && setPick(file));
    const options: Array<SelectOption> =
      choices === null
        ? []
        : [
            { value: randomPick, label: 'Random', detail: randomDetail(choices.random, choices.builtIn) },
            ...choices.builtIn.map((sound, index) => ({ value: sound.id, label: sound.name, detail: 'Built-in', line: index === 0 })),
            ...choices.files.map((file, index) => ({ value: file, label: fileName(file), detail: 'Sound folder', line: index === 0 })),
            ...(pick === null || choices.builtIn.some((sound) => sound.id === pick) || choices.files.includes(pick) ? [] : [{ value: pick, label: fileName(pick), detail: choices.picked.missing ? 'Missing' : 'Your file', line: true }]),
            { value: choosePick, label: 'Choose a file…', line: true },
          ];
    const playable = choices?.picked.files ?? [];
    return (
      <tr data-testid="sound-kind" data-kind={kind}>
        <td className="py-1 pr-3">{kindNames[kind]}</td>
        <td className="pr-3">
          <api.Checkbox label={`${kindNames[kind]} sound`} checked={sounds?.[kind] !== false} onChange={(on) => api.setSetting('sounds', { ...sounds, [kind]: on })} />
        </td>
        <td className="py-1 pr-3">
          {choices === null ? (
            <api.Wait text="Reading the files…" />
          ) : (
            <div className="flex flex-col gap-0.5">
              <api.Select label={`${kindNames[kind]} sound file`} value={pick ?? randomPick} options={options} onChange={(value) => (value === choosePick ? choose() : setPick(value === randomPick ? null : value))} className="w-56" />
              {choices.picked.missing && <span className="text-red">The file is missing, so Random plays.</span>}
            </div>
          )}
        </td>
        <td className="pr-3">
          <span className="flex gap-1.5">
            <button type="button" className="btn btn-secondary" disabled={playable.length === 0} onClick={() => playable.length > 0 && void api.playSound(playable[Math.floor(Math.random() * playable.length)] ?? '', volume / 100)}>
              Play
            </button>
            <api.BusyButton className="btn btn-secondary" onClick={() => api.call('openFolder', { folder, kind }).then((answer) => api.openPath(answer.path))}>
              Open folder
            </api.BusyButton>
          </span>
        </td>
        <td>
          <api.Checkbox label={`${kindNames[kind]} Windows notification`} checked={notifications?.[kind] !== false} onChange={(on) => api.setSetting('notifications', { ...notifications, [kind]: on })} />
        </td>
      </tr>
    );
  }

  function SoundSection() {
    const folder = api.useSetting('soundFolder');
    const volume = api.useSetting('volume') ?? 100;
    return (
      <div className="flex flex-col gap-3">
        <label className="flex items-center gap-2">
          Sound folder
          <input className="field h-7 flex-1" aria-label="Sound folder" placeholder="sounds in the Claude folder" defaultValue={folder ?? ''} onBlur={(event) => api.setSetting('soundFolder', event.target.value.trim() === '' ? undefined : event.target.value.trim())} />
        </label>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2">
            Volume
            <api.Range label="Volume" min={0} max={100} value={volume} onChange={(next) => api.setSetting('volume', next)} />
            <span className="text-muted">{volume}%</span>
          </label>
          <MuteButton />
        </div>
        <p className="text-muted">Random plays a file of the folder of the kind in the sound folder, else a file at the top of the sound folder, else a built-in sound.</p>
        <table className="w-max">
          <thead>
            <tr className="text-left text-muted">
              <th className="pr-3 font-normal">Alert</th>
              <th className="pr-3 font-normal">Sound</th>
              <th className="pr-3 font-normal">File</th>
              <th className="pr-3 font-normal" />
              <th className="font-normal">Windows notification</th>
            </tr>
          </thead>
          <tbody>
            {soundKinds.map((kind) => (
              <KindRow key={kind} kind={kind} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return {
    background: AlertPlayer,
    windowBackground: MuteLink,
    settings: { title: 'Audio', names: ['Audio', 'Sound folder', 'Volume', 'Sound', 'Built-in sound', 'Random', 'Choose a file', 'Windows notification', 'Play', 'Open folder', 'Mute sounds'], component: SoundSection },
    pages: [{ id: 'main', title: 'Inbox', component: InboxPage, button: { count: 'unread', preview: Preview }, label: (state: unknown) => chipNames[(filtersOf(state) ?? defaultFilters).chip] }],
  };
});
