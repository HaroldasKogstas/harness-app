export type TabName = { project: string | null; name: string; longName?: string };

const key = 'harness.tabNames';

export function savedTabNames(): Readonly<Record<string, TabName>> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, TabName>;
  } catch {
    return {};
  }
}

export function saveTabNames(names: Readonly<Record<string, TabName>>): void {
  try {
    localStorage.setItem(key, JSON.stringify(names));
  } catch {
    return;
  }
}
