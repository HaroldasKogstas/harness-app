import type { z } from '@harness/extension-api';
import type { LogRow as LogRowSchema } from '../shared.ts';

export type LogRow = z.infer<typeof LogRowSchema>;

export const laneWidth = 12;

export const laneText = ['text-lane-1', 'text-lane-2', 'text-lane-3', 'text-lane-4', 'text-lane-5', 'text-lane-6', 'text-lane-7', 'text-lane-8'] as const;
export const graphText = ['text-graph-1', 'text-graph-2', 'text-graph-3', 'text-graph-4', 'text-graph-5', 'text-graph-6', 'text-graph-7', 'text-graph-8'] as const;
export const graphBorder = ['border-graph-1', 'border-graph-2', 'border-graph-3', 'border-graph-4', 'border-graph-5', 'border-graph-6', 'border-graph-7', 'border-graph-8'] as const;
export const graphFill = ['bg-graph-1/30', 'bg-graph-2/30', 'bg-graph-3/30', 'bg-graph-4/30', 'bg-graph-5/30', 'bg-graph-6/30', 'bg-graph-7/30', 'bg-graph-8/30'] as const;
export const laneBg = ['bg-lane-1', 'bg-lane-2', 'bg-lane-3', 'bg-lane-4', 'bg-lane-5', 'bg-lane-6', 'bg-lane-7', 'bg-lane-8'] as const;

export const lane = <T,>(list: readonly T[], color: number): T => list[((color % list.length) + list.length) % list.length] as T;

export function graphColumns(row: Pick<LogRow, 'node' | 'edges'>): number {
  let most = row.node;
  for (let index = 0; index + 1 < row.edges.length; index += 4) most = Math.max(most, row.edges[index] ?? 0, row.edges[index + 1] ?? 0);
  return most + 1;
}

export const nodeX = (column: number): number => column * laneWidth + laneWidth / 2;
const x = nodeX;

function edgePath(from: number, to: number, kind: number, height: number): string {
  const mid = height / 2;
  const [a, b] = [x(from), x(to)];
  if (kind === 1) return a === b ? `M${a} 0V${mid}` : `M${a} 0Q${a} ${mid} ${b} ${mid}`;
  if (kind === 2) return a === b ? `M${a} ${mid}V${height}` : `M${a} ${mid}Q${b} ${mid} ${b} ${height}`;
  return a === b ? `M${a} 0V${height}` : `M${a} 0C${a} ${mid} ${b} ${mid} ${b} ${height}`;
}

export function Graph({ row, height, fold }: { row: LogRow; height: number; fold?: boolean }) {
  const width = graphColumns(row) * laneWidth;
  const mid = height / 2;
  const cx = x(row.node);
  const edges: Array<{ path: string; color: number }> = [];
  for (let index = 0; index + 3 < row.edges.length; index += 4) edges.push({ path: edgePath(row.edges[index] ?? 0, row.edges[index + 1] ?? 0, row.edges[index + 3] ?? 0, height), color: row.edges[index + 2] ?? 0 });
  const merge = row.parents.length > 1;
  const dashed = row.behind || row.kind === 'lost';
  let node;
  if (row.kind === 'stash') node = <rect x={cx - 3.5} y={mid - 3.5} width={7} height={7} rx={1.5} strokeWidth={1.5} stroke="currentColor" className="fill-glass" />;
  else if (merge && fold !== undefined)
    node = (
      <>
        <circle data-testid="merge-handle" cx={cx} cy={mid} r={5.5} stroke="currentColor" strokeWidth={1.5} strokeDasharray={dashed ? '2.2 1.6' : undefined} className="fill-glass" />
        <path d={fold ? `M${cx - 1} ${mid - 2.5}L${cx + 1.5} ${mid}L${cx - 1} ${mid + 2.5}` : `M${cx - 2.5} ${mid - 1}L${cx} ${mid + 1.5}L${cx + 2.5} ${mid - 1}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      </>
    );
  else if (merge || dashed) node = <circle cx={cx} cy={mid} r={3.2} stroke="currentColor" strokeWidth={1.5} strokeDasharray={dashed ? '2 1.4' : undefined} className="fill-glass" />;
  else node = <circle cx={cx} cy={mid} r={3} fill="currentColor" />;
  return (
    <svg aria-hidden="true" data-testid="commit-graph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="flex-none overflow-visible">
      {edges.map((edge, index) => (
        <path key={index} d={edge.path} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={lane(graphText, edge.color)} />
      ))}
      <g className={lane(graphText, row.color)}>{node}</g>
    </svg>
  );
}
