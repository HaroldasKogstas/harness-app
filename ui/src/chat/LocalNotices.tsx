import { useEffect, useRef, useState } from 'react';
import type { NoticeAction } from '@harness/extension-api';
import { Spinner } from '../Spinner.tsx';

export type Notice = { id: number; text: string; actions?: readonly NoticeAction[]; busy?: boolean; warm?: true; answers?: true };

export const noticeCap = 50;

export type NoticeAnchor = { row: string | null; inside?: true };

export const noticeAnchors = new Map<number, NoticeAnchor>();

export type PlacedNotices<R> = { row: R; inside?: Notice[] } | { notices: Notice[]; key: string };

export function placeNotices<R extends { id: string; kind: string }>(rows: readonly R[], notices: readonly Notice[], anchors: Map<number, NoticeAnchor>, loaded: boolean, open: string | null = null, shown: (row: R) => boolean = () => true): PlacedNotices<R>[] {
  const ids = new Set(rows.map((row) => row.id));
  const above = rows[0]?.kind === 'gap';
  const last = rows.findLast(shown);
  if (loaded && last?.kind !== 'gap') {
    for (const notice of notices) {
      const anchor = anchors.get(notice.id);
      if (anchor === undefined || (anchor.row !== null && !above && !ids.has(anchor.row))) anchors.set(notice.id, last === undefined ? { row: null } : last.id === open ? { row: last.id, inside: true } : { row: last.id });
    }
  }
  const places = new Map<string, Notice[]>();
  for (const notice of notices) {
    const anchor = anchors.get(notice.id);
    const place = anchor === undefined ? 'end' : anchor.row === null ? 'top' : `${anchor.inside === true ? 'in' : 'after'}:${anchor.row}`;
    places.set(place, [...(places.get(place) ?? []), notice]);
  }
  const group = (place: string): PlacedNotices<R>[] => {
    const list = places.get(place);
    return list === undefined ? [] : [{ notices: list, key: `notices-${list[0]?.id ?? 0}` }];
  };
  return [
    ...(above ? [] : group('top')),
    ...rows.flatMap((row) => {
      const inside = places.get(`in:${row.id}`);
      return [inside === undefined ? { row } : { row, inside }, ...group(`after:${row.id}`)];
    }),
    ...group('end'),
  ];
}

export function PageNotices({ notices, onAction, onClose }: { notices: readonly Notice[]; onAction(id: number): void; onClose(id: number): void }) {
  const [openedAt] = useState(() => Date.now());
  return <LocalNotices notices={notices.filter((notice) => notice.id >= openedAt).slice(-3)} onAction={onAction} onClose={onClose} closeAfterMs={10_000} />;
}

export function LocalNotices({ notices, onAction, onClose, closeAfterMs }: { notices: readonly Notice[]; onAction?(id: number): void; onClose?(id: number): void; closeAfterMs?: number }) {
  const [running, setRunning] = useState<ReadonlySet<number>>(new Set());
  const close = useRef(onClose);
  close.current = onClose;
  const brief = notices.filter((notice) => notice.actions?.every((action) => action.brief === true) === true && !running.has(notice.id)).map((notice) => notice.id);
  const quiet = notices.filter((notice) => notice.actions === undefined && notice.busy !== true).map((notice) => notice.id);
  useEffect(() => {
    if (closeAfterMs === undefined) return;
    const timers = quiet.map((id) => setTimeout(() => close.current?.(id), closeAfterMs));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [quiet.join(' '), closeAfterMs]);
  useEffect(() => {
    if (closeAfterMs === undefined) return;
    const timers = brief.map((id) => setTimeout(() => close.current?.(id), closeAfterMs * 2));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [brief.join(' '), closeAfterMs]);
  if (notices.length === 0) return null;
  const shown = closeAfterMs === undefined ? notices : notices.filter((notice, at) => notice.actions !== undefined || !notices.slice(at + 1).some((later) => later.text === notice.text));
  return (
    <div className="flex flex-col gap-1">
      {shown.map((notice) => (
        <div key={notice.id} role="note" data-testid="local-notice" aria-busy={notice.busy === true || running.has(notice.id) || undefined} className="flex flex-col items-center gap-1.5 self-center whitespace-pre-line rounded-[3px] border border-line2 bg-raised px-3 py-1 font-mono text-sm text-muted">
          <p className="flex items-center gap-2">
            {(notice.busy === true || running.has(notice.id)) && <Spinner />}
            <span className="min-w-0">{notice.text}</span>
            {onClose !== undefined && (
              <button type="button" aria-label="Close the notice" onClick={() => onClose(notice.id)} className="reach rounded-[3px] px-1 text-faint hover:bg-hover hover:text-text">
                ×
              </button>
            )}
          </p>
          {notice.actions !== undefined && (
            <span className="flex gap-1.5">
              {notice.actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    onAction?.(notice.id);
                    const result = action.run();
                    if (!(result instanceof Promise)) {
                      if (closeAfterMs !== undefined) onClose?.(notice.id);
                      return;
                    }
                    setRunning((set) => new Set([...set, notice.id]));
                    void result.catch(() => {}).finally(() => setRunning((set) => new Set([...set].filter((id) => id !== notice.id))));
                  }}
                >
                  {action.label}
                </button>
              ))}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
