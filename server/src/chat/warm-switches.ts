import type { ChatRow, ChatWarmSwitch } from '@harness/protocol/chat';
import type { WarmSwitch } from '@harness/protocol/keep-warm';

export function timeOf(row: ChatRow): number | null {
  const time = row.kind === 'turn' ? (row.started ?? row.finished) : 'time' in row ? row.time : null;
  if (time === null) return null;
  const at = Date.parse(time);
  return Number.isNaN(at) ? null : at;
}

export function withWarmSwitches(rows: readonly ChatRow[], switches: readonly WarmSwitch[]): ChatRow[] {
  if (switches.length === 0) return [...rows];
  const times = rows.map(timeOf);
  const after = new Map<number, ChatWarmSwitch[]>();
  for (const { id, ...rest } of switches.toSorted((a, b) => a.at - b.at || a.id - b.id)) {
    const place = times.findLastIndex((time) => time !== null && time <= rest.at);
    after.set(place, [...(after.get(place) ?? []), { kind: 'warm-switch', id: `warm-switch-${id}`, ...rest }]);
  }
  return [...(after.get(-1) ?? []), ...rows.flatMap((row, index) => [row, ...(after.get(index) ?? [])])];
}
