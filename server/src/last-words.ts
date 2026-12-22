import fsp from 'node:fs/promises';

const freshMs = 5000;
const longest = 300;

export function lastWordsOf(text: string): string | null {
  const lines = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/).map((line) => line.trim());
  const said = lines.findLast((line) => line !== '' && !line.startsWith('[claude-code:') && !line.startsWith('Ignoring ') && !line.startsWith('at '));
  return said === undefined ? null : said.length > longest ? `${said.slice(0, longest)}…` : said;
}

export async function readLastWords(file: string, now: number = Date.now()): Promise<string | null> {
  await new Promise((resolve) => setTimeout(resolve, 150));
  try {
    if ((await fsp.stat(file)).mtimeMs < now - freshMs) return null;
    return lastWordsOf(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}
