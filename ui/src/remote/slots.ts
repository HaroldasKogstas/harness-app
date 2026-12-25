import { placeless, type RemoteTabState } from '@harness/protocol/tabs';

export type SlotKind = 'session' | 'page' | 'form';

export type Want = { tab: string; kind: SlotKind; base: string; target: string; state: RemoteTabState };

export type Slot = Omit<Want, 'tab'> & { id: string; tab: string | null };

export type SlotRules = { limit: number; spare: string | null; first?: Omit<Want, 'tab'> | undefined; loads: boolean; takes(slot: string): boolean; ended(slot: string): boolean; nextId(): string };

const follows = (slot: Slot, want: Want): boolean => slot.kind === want.kind && slot.base === want.base;

export function seated(before: readonly Slot[], wants: readonly Want[], shown: readonly string[], { limit, spare, first, loads, takes, ended, nextId }: SlotRules): Slot[] {
  const wanted = new Map(wants.map((want) => [want.tab, want]));
  let rest = before.flatMap((slot): Slot[] => {
    const want = slot.tab === null ? undefined : wanted.get(slot.tab);
    if (want !== undefined && follows(slot, want)) return [{ ...slot, ...want }];
    return slot.kind === 'form' || ended(slot.id) ? [] : [{ ...slot, tab: null }];
  });
  const front = shown.flatMap((tab): Slot[] => {
    const want = wanted.get(tab);
    if (want === undefined) return [];
    const free = rest.filter((slot) => slot.tab === null && follows(slot, want));
    const found = rest.find((slot) => slot.tab === tab) ?? free.find((slot) => slot.target === want.target && (takes(slot.id) || placeless(want.state) === want.state)) ?? free.findLast((slot) => takes(slot.id));
    rest = rest.filter((slot) => slot !== found);
    return [{ ...want, id: found?.id ?? nextId() }];
  });
  const most = Math.max(0, limit - front.length);
  const twin = spare === null || !loads ? undefined : (front.find((slot) => slot.kind === 'session' && slot.state.device === spare) ?? (first?.state.device === spare ? first : undefined));
  const kept = rest.findLast((slot) => slot.tab === null && slot.kind === 'session' && slot.state.device === spare);
  const next = [...front, ...rest.filter((slot, index) => index < most || slot === kept)];
  return twin === undefined || kept !== undefined ? next : [...next, { ...twin, id: nextId(), tab: null }];
}
