const clipboardPermissions = new Set(['clipboard-read', 'clipboard-sanitized-write']);

export const noFrames: ReadonlySet<string> = new Set();

export function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function frameSources(headers: Record<string, string | string[]> | undefined): ReadonlySet<string> {
  const policy = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === 'content-security-policy')?.[1];
  const text = Array.isArray(policy) ? policy[0] : policy;
  const directive = text
    ?.split(';')
    .map((part) => part.trim().split(/\s+/))
    .find(([name]) => name?.toLowerCase() === 'frame-src');
  return new Set(
    (directive ?? []).slice(1).flatMap((source) => {
      const origin = originOf(source);
      return origin !== null && !source.includes('*') && origin === source.replace(/\/$/, '') ? [origin] : [];
    }),
  );
}

export function frameLoads(url: string, harness: string | null, frames: ReadonlySet<string>): boolean {
  const origin = originOf(url);
  return origin !== null && (origin === harness || frames.has(origin));
}

export type PermissionAsk = { permission: string; url: string | undefined; mainFrame: boolean; harness: string | null; frames: ReadonlySet<string>; devClipboard: boolean };

export function permitted(ask: PermissionAsk): boolean {
  if (ask.mainFrame) return true;
  const origin = ask.url === undefined ? null : originOf(ask.url);
  if (origin === null) return false;
  if (origin === ask.harness) return true;
  return ask.frames.has(origin) && !ask.devClipboard && clipboardPermissions.has(ask.permission);
}
