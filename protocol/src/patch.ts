type Fields = Record<string, unknown>;

type Run = [from: number, count: number] | { add: unknown[] };

export type Patch = [kind: 'set', value: unknown] | [kind: 'fields', change: Record<string, Patch>, drop: string[]] | [kind: 'list', runs: Run[], change: Record<string, Patch>];

const mostItems = 200_000;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

const names = ['id', 'sessionId', 'path', 'day'] as const;

function nameOf(item: unknown): string {
  if (isFields(item)) for (const name of names) if (item[name] !== undefined) return `${name} ${String(item[name])}`;
  return JSON.stringify(item) ?? '';
}

export function patchOf(before: unknown, after: unknown): Patch | null {
  if (Object.is(before, after)) return null;
  if (Array.isArray(before) && Array.isArray(after)) return listPatch(before, after);
  if (!isFields(before) || !isFields(after)) return ['set', after];
  const change: Record<string, Patch> = {};
  for (const [key, value] of Object.entries(after)) {
    if (value === undefined) continue;
    const patch = Object.hasOwn(before, key) && before[key] !== undefined ? patchOf(before[key], value) : (['set', value] satisfies Patch);
    if (patch !== null) change[key] = patch;
  }
  const drop = Object.keys(before).filter((key) => before[key] !== undefined && after[key] === undefined);
  return Object.keys(change).length === 0 && drop.length === 0 ? null : ['fields', change, drop];
}

function listPatch(before: readonly unknown[], after: readonly unknown[]): Patch | null {
  const places = new Map<string, number>();
  before.forEach((item, index) => {
    const name = nameOf(item);
    if (!places.has(name)) places.set(name, index);
  });
  const runs: Run[] = [];
  const change: Record<string, Patch> = {};
  after.forEach((item, index) => {
    const from = places.get(nameOf(item));
    const last = runs.at(-1);
    if (from === undefined) {
      if (last !== undefined && 'add' in last) last.add.push(item);
      else runs.push({ add: [item] });
      return;
    }
    if (Array.isArray(last) && last[0] + last[1] === from) last[1]++;
    else runs.push([from, 1]);
    const patch = patchOf(before[from], item);
    if (patch !== null) change[index] = patch;
  });
  const same = before.length === after.length && Object.keys(change).length === 0 && (after.length === 0 || (runs.length === 1 && Array.isArray(runs[0]) && runs[0][0] === 0));
  return same ? null : ['list', runs, change];
}

const bad = (): never => {
  throw new Error('The update does not fit the last value.');
};

export function withPatch(before: unknown, patch: unknown): unknown {
  if (!Array.isArray(patch)) return bad();
  const [kind, first, second] = patch as unknown[];
  if (kind === 'set') return first;
  if (kind === 'fields') {
    if (!isFields(before) || !isFields(first) || !Array.isArray(second)) return bad();
    const next = new Map(Object.entries(before).filter(([key]) => !second.includes(key)));
    for (const [key, part] of Object.entries(first)) next.set(key, withPatch(next.get(key), part));
    return Object.fromEntries(next);
  }
  if (kind !== 'list' || !Array.isArray(before) || !Array.isArray(first) || !isFields(second)) return bad();
  const next: unknown[] = [];
  for (const run of first as unknown[]) {
    if (isFields(run) && Array.isArray(run['add'])) for (const item of run['add']) next.push(item);
    else {
      const [from, count] = Array.isArray(run) ? (run as unknown[]) : [];
      if (!Number.isInteger(from) || !Number.isInteger(count) || (from as number) < 0 || (count as number) < 1 || (from as number) + (count as number) > before.length || next.length + (count as number) > mostItems) return bad();
      for (const item of before.slice(from as number, (from as number) + (count as number))) next.push(item);
    }
  }
  for (const [key, part] of Object.entries(second)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= next.length) return bad();
    next[index] = withPatch(next[index], part);
  }
  return next;
}
