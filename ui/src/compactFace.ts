import { compactLabel, compactMost, compactSize, type CompactView, type CompactWindow } from '@harness/protocol/compact';

export type CompactFace = { value: CompactWindow; face: string | null; next: string | null; title: string };

export const choiceName = (value: CompactWindow): string => (value === compactMost ? '1M · full window' : compactLabel(value));

export function compactFace(view: CompactView | undefined, global: CompactWindow): CompactFace {
  const own = view?.own ?? null;
  const value = own ?? global;
  const point = view?.point ?? null;
  const engine = view?.engine ?? null;
  const pending = engine !== null && engine !== value;
  const used = pending ? engine : value;
  const face = point !== null ? compactSize(point) : used === 'auto' ? null : compactSize(used);
  const next = !pending ? null : view?.held === true ? `${compactLabel(value)} from the next start of the Session. Remote Control keeps it running now.` : `${compactLabel(value)} from the next Turn.`;
  const now = pending ? (point === null ? `Now the Session runs with ${compactLabel(engine)}.` : `Now the Session compacts at ${point.toLocaleString('en-US')} tokens (${compactLabel(engine)}).`) : point === null ? 'The next Turn shows where the Session compacts.' : `The Session compacts at ${point.toLocaleString('en-US')} tokens.`;
  const title = [`Auto-compact window: ${choiceName(value)}, ${own === null ? 'the default of all Sessions' : 'the value of this Session'}.`, next, now].filter((part) => part !== null).join(' ');
  return { value, face, next, title };
}
