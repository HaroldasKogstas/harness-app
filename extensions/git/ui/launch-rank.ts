export type LaunchItem = { kind: string; label: string; detail: string };

const kindOrder = ['Command', 'Repo', 'Branch', 'Remote', 'Open', 'Tag', 'Stash'];
const parts = /[\\/ _.:-]/;

const startsAt = (text: string, at: number): boolean => at === 0 || parts.test(text[at - 1] ?? '') || (/[a-z0-9]/.test(text[at - 1] ?? '') && /[A-Z]/.test(text[at] ?? ''));

function wordStart(label: string, word: string): boolean {
  const lower = label.toLowerCase();
  for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) if (startsAt(label, at)) return true;
  return false;
}

function lettersFit(label: string, letters: string): boolean {
  const lower = label.toLowerCase();
  const dead = new Set<number>();
  const fit = (letter: number, from: number): boolean => {
    if (letter === letters.length) return true;
    const key = letter * 1000 + from;
    if (dead.has(key)) return false;
    for (let at = lower.indexOf(letters[letter] ?? '', from); at !== -1; at = lower.indexOf(letters[letter] ?? '', at + 1))
      if ((startsAt(label, at) || (letter > 0 && at === from)) && fit(letter + 1, at + 1)) return true;
    dead.add(key);
    return false;
  };
  return fit(0, 0);
}

export function launchScore(query: string, { kind, label, detail }: LaunchItem): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  const whole = words.join(' ');
  const lower = label.toLowerCase();
  const place = kindOrder.indexOf(kind);
  const own = (place === -1 ? 0 : kindOrder.length - place) - (kind === 'Command' ? 0 : Math.min(label.length, 900) / 1000);
  if (lower === whole) return 900 + own;
  if (lower.endsWith(`/${whole}`)) return 800 + own;
  if (lower.startsWith(whole)) return 700 + own;
  if (words.every((word) => wordStart(label, word))) return 600 + own;
  if (words.every((word) => lower.includes(word))) return 500 + own;
  if (words.every((word) => lower.includes(word) || detail.toLowerCase().includes(word))) return 400 + own;
  return whole.length > 1 && lettersFit(label, words.join('')) ? 300 + own : null;
}
