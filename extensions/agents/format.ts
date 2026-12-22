export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 999_500) return `${Number((tokens / 1000).toFixed(tokens < 10_000 ? 1 : 0))}k`;
  return `${Number((tokens / 1_000_000).toFixed(1))}M`;
}

export function formatIdle(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return 'less than a minute';
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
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
