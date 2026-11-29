export function formatTook(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min`;
  return `${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;
}

export function formatTokens(tokens: number): string {
  if (tokens < 1000) return `${tokens} tok`;
  if (tokens < 1_000_000) return `${(tokens / 1000).toFixed(tokens < 10_000 ? 1 : 0)}k tok`;
  return `${(tokens / 1_000_000).toFixed(1)}M tok`;
}

export type KindParts = { type: string | null; model: string | null; effort: string | null };

const kindLength = (parts: ReadonlyArray<string | null>): number => parts.filter((part) => part !== null).join(' · ').length;

export function kindParts(kind: KindParts, chars: number): KindParts {
  if (kindLength([kind.type, kind.model, kind.effort]) <= chars) return kind;
  if (kind.type === null) return kind;
  return { ...kind, model: null };
}

export function clockOf(at: number): string {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
}

export function idleRadius(idleMs: number): number {
  const minutes = Math.max(0, idleMs) / 60_000;
  const stops: Array<[number, number]> = [
    [0, 0.25],
    [5, 0.5],
    [30, 0.75],
    [120, 1],
  ];
  for (let index = 1; index < stops.length; index++) {
    const [m1, r1] = stops[index] as [number, number];
    const [m0, r0] = stops[index - 1] as [number, number];
    if (minutes <= m1) return r0 + ((r1 - r0) * (minutes - m0)) / (m1 - m0);
  }
  return 1;
}

export function angleOf(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 4294967296) * Math.PI * 2;
}
