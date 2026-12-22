import type { SessionModel, Subagent, TranscriptLine } from '@harness/extension-api';
import type { SearchHit } from '@harness/protocol/search';
import type { HitRow } from './query.ts';

type Spot = { turn: string | null; sidePath: boolean };
type Place = Spot & { order: number };

function placesOf(model: SessionModel): { main: Map<string, Place>; inSubagents: Map<string, Place> } {
  const turnOf = new Map(model.turns.flatMap((turn) => turn.lines.map((uuid) => [uuid, turn.start] as const)));
  const calledAt = Map.groupBy(model.subagents, (subagent) => subagent.callLine);
  const main = new Map<string, Place>();
  const inSubagents = new Map<string, Place>();
  const placed = new Set<string>();
  let order = 0;
  const place = (lines: readonly TranscriptLine[], agentId: string | null, from?: Spot): void => {
    for (const line of lines) {
      const spot = from ?? { turn: turnOf.get(line.uuid) ?? null, sidePath: line.sidePath };
      (agentId === null ? main : inSubagents).set(line.uuid, { order: order++, ...spot });
      for (const subagent of calledAt.get(line.uuid) ?? []) enter(subagent, agentId, spot);
    }
  };
  const enter = (subagent: Subagent, parent: string | null, spot: Spot): void => {
    if (subagent.parentAgentId !== parent || placed.has(subagent.agentId)) return;
    placed.add(subagent.agentId);
    place(subagent.lines, subagent.agentId, spot);
  };
  place(model.lines, null);
  for (const subagent of model.subagents) enter(subagent, subagent.parentAgentId, { turn: null, sidePath: false });
  return { main, inSubagents };
}

export type SidePaths = { main: ReadonlySet<string>; inSubagents: ReadonlySet<string> };

export function sidePathsOf(model: SessionModel): SidePaths {
  const { main, inSubagents } = placesOf(model);
  const side = (places: Map<string, Place>): Set<string> => new Set([...places].flatMap(([uuid, place]) => (place.sidePath ? [uuid] : [])));
  return { main: side(main), inSubagents: side(inSubagents) };
}

export function placeHits(model: SessionModel, rows: readonly HitRow[]): SearchHit[] {
  const { main, inSubagents } = placesOf(model);
  return rows
    .flatMap((row) => {
      const at = (row.kind === 'subagent' ? inSubagents : main).get(row.uuid);
      return at === undefined ? [] : [{ hit: { ...row, turn: at.turn, sidePath: at.sidePath }, order: at.order }];
    })
    .sort((a, b) => a.order - b.order)
    .map(({ hit }) => hit);
}
