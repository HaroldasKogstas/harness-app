import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { AdminView } from '@harness/protocol/sessions';
import { elapsed } from '@harness/protocol/took';
import { stamp } from '@harness/protocol/when';
import { DeviceIcon } from './devices/icons.tsx';
import type { RowDevice } from './devices/sidebar.ts';
import { useInside, zoomOf } from './float.ts';
import { Icon } from './icons.tsx';
import { useDismiss } from './SessionMenu.tsx';
import { Spinner } from './Spinner.tsx';
import { BusyButton } from './Wait.tsx';

export type AdminRow = { id: string; name: string; view: AdminView; device: RowDevice | null };

export type AdminRights = { rows: readonly AdminRow[]; onOpen(row: AdminRow): void; onOff(row: AdminRow): void; onAgain: (() => void) | null; onLog: (() => Promise<string | null>) | null };

const noRights: AdminRights = { rows: [], onOpen: () => {}, onOff: () => {}, onAgain: null, onLog: null };

export const AdminRightsContext = createContext<AdminRights>(noRights);

let newest = noRights;

export const keepAdminRights = (rights: AdminRights): void => {
  newest = rights;
};

export function adminMenu(): MenuEntry[] {
  const { rows, onLog } = newest;
  return [
    { id: 'admin-all-off', label: 'Turn off for all', ...(rows.length === 0 ? { off: 'No Session has administrator rights' } : {}), run: () => newest.rows.forEach((row) => newest.onOff(row)) },
    ...(onLog === null ? [] : [{ id: 'admin-log', label: 'Open the log of the commands', run: () => void onLog() }]),
  ];
}

export function adminRowsOf(views: Readonly<Record<string, AdminView>>, nameOf: (id: string) => string, deviceOf: (id: string) => RowDevice | null): AdminRow[] {
  const rank = ({ view }: AdminRow): number => (view.state === 'ended' ? 1 : 0);
  return Object.entries(views)
    .flatMap(([id, view]) => {
      const device = deviceOf(id);
      return view.state === 'planned' || device?.online === false ? [] : [{ id, name: nameOf(id), view, device }];
    })
    .sort((a, b) => rank(a) - rank(b) || b.view.since - a.view.since);
}

const tones: Record<AdminView['state'], string> = { planned: 'text-acc2', asking: 'text-acc2 opacity-60', on: 'text-acc2', ended: 'text-red' };

const words: Record<AdminView['state'], string> = { planned: 'starts with the Session', asking: 'Windows asks now', on: 'on', ended: 'ended' };

const marks: Record<AdminView['state'], string> = {
  planned: 'Admin mode starts with this Session.',
  asking: 'Admin mode waits for the question of Windows.',
  on: 'Admin mode is on: the agent of this Session can run commands with administrator rights.',
  ended: 'Admin mode has no administrator rights now, because the PC restarted or the Harness was off for more than 10 minutes.',
};

export const adminWords = (view: AdminView | undefined): string[] => (view === undefined ? [] : [view.state === 'ended' ? 'Admin mode ended' : 'Admin mode']);

export const countText = (count: number): string => (count === 1 ? '1 Session' : `${count} Sessions`);

export function AdminMark({ view }: { view: AdminView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="admin-mark" title={marks[view.state]} className={`flex-none ${tones[view.state]}`}>
      <Icon name="shield" className="size-3" />
    </span>
  );
}

function useClock(ms: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return now;
}

export function stateText(view: AdminView, now: number): string {
  const minutes = Math.floor((now - view.since) / 60_000) * 60_000;
  const parts = [
    words[view.state],
    ...(view.state === 'on' ? [`since ${stamp(view.since, now)}`] : []),
    ...(view.state === 'on' && minutes > 0 ? [elapsed(minutes).replace(' 0s', '')] : []),
    ...(view.by === undefined ? [] : [`turned on from ${view.by}`]),
  ];
  return parts.join(' · ');
}

function Command({ last, now }: { last: NonNullable<AdminView['last']>; now: number }) {
  const runs = last.ended === null;
  return (
    <span data-testid="admin-command" title={`${runs ? 'Runs now' : `Last command, ended ${stamp(last.ended ?? now, now)}`}:\n${last.command}`} className="flex max-w-full min-w-0 items-center gap-1.5 text-sm">
      {runs ? <Spinner className="size-3 flex-none" /> : <span className="flex-none text-faint">{stamp(last.ended ?? now, now)}</span>}
      <code className={`min-w-0 truncate font-mono ${runs ? 'text-text' : 'text-muted'}`}>{last.command}</code>
      {runs && <span className="flex-none font-mono text-acc2 tabular-nums">{elapsed(now - last.at)}</span>}
    </span>
  );
}

function Row({ row, now, busy, onOpen, onOff }: { row: AdminRow; now: number; busy: boolean; onOpen(): void; onOff(): void }) {
  const { view, device } = row;
  const text = stateText(view, now);
  return (
    <li data-testid="admin-row" data-state={view.state} aria-label={row.name} className="flex min-w-0 items-start gap-2">
      <Icon name="shield" className={`mt-[3px] size-3.5 flex-none ${tones[view.state]}`} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="flex max-w-full min-w-0 items-center gap-1.5">
          <button type="button" className="min-w-0 truncate text-left hover:underline" title={row.id.startsWith('tab:') ? 'Open the New Session form' : 'Open the Session'} onClick={onOpen}>
            {row.name}
          </button>
          {device !== null && <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={!device.online} label={device.name} className="flex-none" />}
        </span>
        <span className={`max-w-full truncate text-sm ${view.state === 'ended' ? 'text-red' : 'text-muted'}`} title={text}>
          {text}
        </span>
        {view.last !== undefined && <Command last={view.last} now={now} />}
      </div>
      <BusyButton className="btn btn-secondary phone-hit h-6 flex-none px-2 text-sm" busy={busy} onClick={onOff}>
        {view.state === 'ended' ? 'Remove' : 'Turn off'}
      </BusyButton>
    </li>
  );
}

const answerMs = 5000;

const keyOf = ({ id, view }: AdminRow): string => `${id} ${view.since}`;

export function AdminList({ place, empty, onDone }: { place: 'rail' | 'float' | 'page'; empty: ReactNode; onDone?: () => void }) {
  const rights = use(AdminRightsContext);
  const { rows, onAgain } = rights;
  const onLog = place === 'float' ? rights.onLog : null;
  const now = useClock(rows.some((row) => row.view.last?.ended === null) ? 1000 : 30_000);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState<readonly string[]>([]);
  useEffect(() => {
    if (asked.length === 0) return;
    const timer = window.setTimeout(() => setAsked([]), answerMs);
    return () => window.clearTimeout(timer);
  }, [asked]);
  const turnOff = (some: readonly AdminRow[]): void => {
    setAsked([...asked, ...some.map(keyOf)]);
    some.forEach((row) => rights.onOff(row));
  };
  const ended = onAgain === null ? 0 : rows.filter((row) => row.view.state === 'ended' && row.device === null).length;
  const all = place !== 'rail' && rows.length > 1;
  if (rows.length === 0) return empty;
  return (
    <div data-testid="admin-list" className="flex min-w-0 flex-col gap-2.5">
      <ul className="flex min-w-0 flex-col gap-2.5">
        {rows.map((row) => (
          <Row key={row.id} row={row} now={now} busy={asked.includes(keyOf(row))} onOpen={() => (onDone?.(), rights.onOpen(row))} onOff={() => turnOff([row])} />
        ))}
      </ul>
      {(ended > 0 || all || onLog !== null) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {ended > 0 && (
            <button type="button" className="btn btn-primary phone-hit h-6 px-2 text-sm" title="Windows asks you one time for all of them" onClick={() => onAgain?.()}>
              Turn on again for {countText(ended)}
            </button>
          )}
          {all && (
            <button type="button" className="btn btn-secondary phone-hit h-6 px-2 text-sm" onClick={() => turnOff(rows)}>
              Turn off for all
            </button>
          )}
          {onLog !== null && (
            <BusyButton className="btn btn-secondary phone-hit h-6 px-2 text-sm" onClick={() => onLog().then(setProblem)}>
              Open the log
            </BusyButton>
          )}
        </div>
      )}
      {problem !== null && <p className="text-sm text-muted">{problem}</p>}
    </div>
  );
}

export function AdminRightsPart({ part }: { part: 'list' | 'count' }) {
  const face = shieldFace(use(AdminRightsContext).rows);
  if (part === 'list') return <AdminList place="rail" empty={<p data-none>none</p>} />;
  return face === null ? null : <span className={face.ended ? 'text-red' : 'text-muted'}>{`${face.count} ${face.ended ? 'ended' : 'on'}`}</span>;
}

function AdminPanel({ opener, onClose }: { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  return (
    <div ref={ref} role="dialog" aria-label="Admin rights" style={{ top: ((at?.bottom ?? 0) + 4) / zoom, left: (at?.right ?? 0) / zoom - 380 }} className="no-drag fixed z-50 flex w-[380px] flex-col gap-3 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-3 text-base shadow-[var(--shadow-float)]">
      <h2 className="type-module-title">Admin rights</h2>
      <AdminList place="float" empty={null} onDone={onClose} />
    </div>
  );
}

export function shieldFace(rows: readonly AdminRow[]): { count: number; ended: boolean; text: string } | null {
  if (rows.length === 0) return null;
  const live = rows.filter((row) => row.view.state !== 'ended');
  if (live.length === 0) return { count: rows.length, ended: true, text: `${countText(rows.length)} lost the administrator rights` };
  return { count: live.length, ended: false, text: `${countText(live.length)} ${live.length === 1 ? 'has' : 'have'} administrator rights` };
}

export function AdminShield() {
  const { rows } = use(AdminRightsContext);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const face = shieldFace(rows);
  useEffect(() => {
    if (face === null) setOpen(false);
  }, [face === null]);
  if (face === null) return null;
  return (
    <>
      <button ref={opener} type="button" data-testid="admin-shield" aria-label={face.text} title={open ? undefined : face.text} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`btn btn-plain no-drag flex-none gap-1 px-2 ${face.ended ? 'text-red' : 'text-acc2'}`}>
        <Icon name="shield" />
        <span className="font-mono text-xs">{face.count}</span>
      </button>
      {open && <AdminPanel opener={opener} onClose={close} />}
    </>
  );
}
