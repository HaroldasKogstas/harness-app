export function giveWay(space: number, wanted: readonly number[], least: readonly number[], restLeast: number): number[] {
  const sizes = wanted.map((size, index) => Math.max(size, least[index] ?? 0));
  let over = sizes.reduce((sum, size) => sum + size, 0) + restLeast - space;
  for (let index = 0; index < sizes.length && over > 0; index++) {
    const size = sizes[index] ?? 0;
    const cut = Math.min(over, size - (least[index] ?? 0));
    sizes[index] = size - cut;
    over -= cut;
  }
  if (over <= 0) return sizes;
  const total = least.reduce((sum, size) => sum + size, 0) + restLeast;
  return least.map((size) => (total <= 0 ? 0 : Math.floor((Math.max(0, space) * size) / total)));
}

export type PaneRule = { unit: 'px' | 'share'; initial: number | null; least: number; restLeast: number };

export function paneSize(rule: PaneRule, value: number | null, space: number | null): number | null {
  const wanted = value ?? rule.initial;
  if (wanted === null) return null;
  if (space === null) return rule.unit === 'share' ? null : wanted;
  const size = rule.unit === 'share' ? wanted * space : wanted;
  return Math.round(giveWay(space, [size], [rule.least], rule.restLeast)[0] ?? 0);
}

export function savedValue(rule: PaneRule, size: number, space: number | null): number {
  if (rule.unit === 'px') return Math.round(size);
  return space === null || space <= 0 ? 0.5 : Math.round((size / space) * 10000) / 10000;
}
