export const versionParts = (version: string): number[] | null => {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return found === null ? null : found.slice(1).map(Number);
};

export function compareVersions(a: string, b: string): number {
  const [pa, pb] = [versionParts(a) ?? [0, 0, 0], versionParts(b) ?? [0, 0, 0]];
  for (let index = 0; index < 3; index++) if (pa[index] !== pb[index]) return (pa[index] ?? 0) - (pb[index] ?? 0);
  return 0;
}
