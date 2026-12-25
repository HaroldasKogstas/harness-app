import type { ReactNode } from 'react';
import { ago, day } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { AvatarPicture } from '../github/Picture.tsx';
import { graphText, lane, type LogRow } from '../Graph.tsx';
import { RefChip, type Chip } from '../refLabels.tsx';
import { menuAt } from './parts.tsx';

export const commitHeight = 58;

const laneWidth = 9;
const lanesMost = 6;
const weekMs = 7 * 24 * 3_600_000;

export const shortTime = (time: number): string => (Date.now() - time < weekMs ? ago(time) : day(time));

const laneX = (column: number): number => Math.min(column, lanesMost - 1) * laneWidth + laneWidth / 2;

function edgePath(from: number, to: number, kind: number, height: number): string {
  const mid = height / 2;
  const [a, b] = [laneX(from), laneX(to)];
  if (kind === 1) return a === b ? `M${a} 0V${mid}` : `M${a} 0Q${a} ${mid} ${b} ${mid}`;
  if (kind === 2) return a === b ? `M${a} ${mid}V${height}` : `M${a} ${mid}Q${b} ${mid} ${b} ${height}`;
  return a === b ? `M${a} 0V${height}` : `M${a} 0V${mid}C${a} ${(mid + height) / 2} ${b} ${(mid + height) / 2} ${b} ${height}`;
}

function PhoneGraph({ row, height }: { row: LogRow; height: number }) {
  const edges: Array<{ path: string; color: number }> = [];
  let columns = row.node;
  for (let at = 0; at + 3 < row.edges.length; at += 4) {
    const [from = 0, to = 0, color = 0, kind = 0] = row.edges.slice(at, at + 4);
    columns = Math.max(columns, from, to);
    edges.push({ path: edgePath(from, to, kind, height), color });
  }
  const width = Math.min(columns + 1, lanesMost) * laneWidth;
  const hollow = row.parents.length > 1 || row.behind || row.kind === 'lost';
  return (
    <svg aria-hidden="true" width={width} height={height} className="flex-none overflow-visible">
      {edges.map((edge, index) => (
        <path key={index} d={edge.path} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className={lane(graphText, edge.color)} />
      ))}
      <circle cx={laneX(row.node)} cy={height / 2} r={hollow ? 3.4 : 3.2} stroke="currentColor" strokeWidth={1.6} fill={hollow ? 'var(--bg)' : 'currentColor'} strokeDasharray={row.behind || row.kind === 'lost' ? '2 1.4' : undefined} className={lane(graphText, row.color)} />
    </svg>
  );
}

export type CommitFacts = { sha: string; subject: string; author: string; email: string; time: number };

export function CommitRow({ api, commit, row, chips = [], tone = 'text-text', head = false, tint, badge, note, onOpen, onMenu }: { api: GitUi; commit: CommitFacts; row?: LogRow; chips?: readonly Chip[]; tone?: string; head?: boolean; tint?: string | undefined; badge?: ReactNode; note?: string; onOpen(): void; onMenu?(at: { x: number; y: number }): void }) {
  const shown = chips.filter((chip) => chip.text !== '').slice(0, 2);
  const rest = chips.length - shown.length;
  return (
    <button
      type="button"
      data-testid="phone-commit-row"
      data-sha={commit.sha}
      onClick={onOpen}
      onContextMenu={(event) => {
        if (onMenu === undefined) return;
        event.preventDefault();
        onMenu(menuAt(event));
      }}
      className={`flex h-full w-full items-stretch gap-2 pr-3 text-left active:bg-hover ${row === undefined ? 'pl-3' : 'pl-2'}`}
    >
      {row !== undefined && <PhoneGraph row={row} height={commitHeight} />}
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 border-b border-line">
        <span className="flex min-w-0 items-center gap-1.5">
          {badge}
          <span className={`min-w-0 truncate text-md leading-5 ${tint ?? tone} ${head ? 'font-semibold' : ''}`}>{commit.subject}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-sm leading-[18px] text-faint">
          {shown.length > 0 && (
            <span className="flex max-w-[62%] min-w-0 flex-none items-center gap-1 overflow-hidden">
              {shown.map((chip) => (
                <RefChip key={`${chip.label.kind}:${chip.label.name}`} chip={chip} color={row?.color ?? null} shrink />
              ))}
              {rest > 0 && <span className="flex-none text-xs">{`+${rest}`}</span>}
            </span>
          )}
          {shown.length === 0 && <AvatarPicture api={api} email={commit.email} className="size-4 flex-none rounded-[3px]" />}
          <span className="min-w-0 flex-initial truncate">{note ?? commit.author}</span>
          <span className="flex-none">{shortTime(commit.time)}</span>
          <span className="flex-none font-mono text-xs">{commit.sha.slice(0, 7)}</span>
        </span>
      </span>
    </button>
  );
}
