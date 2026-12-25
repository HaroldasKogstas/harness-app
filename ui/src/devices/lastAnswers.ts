export type Last = { at: number; input: unknown; value: unknown };

const prefix = 'harness-last:';

const known = new Map<string, Last | null>();

const nameOf = (device: string, extension: string, what: string): string => `${prefix}${JSON.stringify([device, extension, what])}`;

function read(name: string): Last | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(name) ?? 'null') as Last | null;
    return parsed !== null && typeof parsed.at === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

export function lastOf(device: string, extension: string, what: string): Last | null {
  const name = nameOf(device, extension, what);
  let last = known.get(name);
  if (last === undefined) known.set(name, (last = read(name)));
  return last;
}

export function keepLast(device: string, extension: string, what: string, last: Last): void {
  const name = nameOf(device, extension, what);
  known.set(name, last);
  try {
    localStorage.setItem(name, JSON.stringify(last));
  } catch {
    localStorage.removeItem(name);
  }
}

export function forgetLast(device: string, extension: string, what: string): void {
  const name = nameOf(device, extension, what);
  known.set(name, null);
  localStorage.removeItem(name);
}

export function dropLast(paired: readonly string[]): void {
  for (const name of [...known.keys(), ...Object.keys(localStorage)]) {
    if (!name.startsWith(prefix)) continue;
    const [device] = JSON.parse(name.slice(prefix.length)) as [string];
    if (paired.includes(device)) continue;
    known.delete(name);
    localStorage.removeItem(name);
  }
}
