const escapeChar = (char: string): string => char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

export function lfsMatch(pattern: string, file: string): boolean {
  let text = pattern.replaceAll('[[:space:]]', ' ');
  const anchored = text.replace(/\/$/, '').includes('/');
  if (text.startsWith('/')) text = text.slice(1);
  let source = '';
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    if (char === '*' && text[at + 1] === '*') {
      if (text[at + 2] === '/') {
        source += '(?:.*/)?';
        at += 2;
      } else {
        source += '.*';
        at += 1;
      }
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '[' && text.indexOf(']', at + 2) !== -1) {
      const end = text.indexOf(']', at + 2);
      source += `[${text.slice(at + 1, end).replace(/^!/, '^').replaceAll('\\', '\\\\')}]`;
      at = end;
    } else if (char === '\\' && at + 1 < text.length) {
      source += escapeChar(text[at + 1] as string);
      at += 1;
    } else source += escapeChar(char);
  }
  const target = anchored ? file : (file.split('/').at(-1) ?? file);
  return new RegExp(`^${source}$`, 'i').test(target);
}

export const patternOf = (tracked: readonly string[], file: string): string | null => tracked.find((pattern) => lfsMatch(pattern, file)) ?? null;
