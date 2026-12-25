const loneMark = /^\s*(?:[-*+]|\d{1,3}[.)]?|#{1,6}|>+|[-=]+|[*_]{1,3}|`{1,2}|~{1,2}|\|)\s*$/;
const fence = /^\s*(?:(?:>|[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/;
const blockStart = /^\s*(?:(?:[-*+]|\d+[.)]|#{1,6}|>)\s+)+/;

function fenceOpen(lines: readonly string[]): boolean {
  let open = '';
  for (const line of lines) {
    const [, mark = '', after = ''] = fence.exec(line) ?? [];
    if (mark === '') continue;
    if (open === '') open = mark.startsWith('`') && after.includes('`') ? '' : mark;
    else if (mark[0] === open[0] && mark.length >= open.length && after.trim() === '') open = '';
  }
  return open !== '';
}

function tableRows(lines: readonly string[]): number {
  const from = lines.findLastIndex((line) => !/^\s*\|/.test(line)) + 1;
  return lines.length - from;
}

const cellsOf = (row: string): number => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).length;

function closed(text: string, open: readonly string[]): string {
  const end = text.trimEnd();
  return `${end}${open.toReversed().join('')}${text.slice(end.length)}`;
}

function closeMarks(run: string): string {
  const open: string[] = [];
  let text = run;
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    if (rest.startsWith('\\')) {
      at += 2;
      continue;
    }
    const tick = /^`+/.exec(rest)?.[0];
    if (tick !== undefined) {
      const end = rest.slice(tick.length).search(new RegExp(`(?<!\`)${tick}(?!\`)`));
      if (end !== -1) {
        at += end + tick.length * 2;
        continue;
      }
      return rest.slice(tick.length).trim() === '' ? closed(text.slice(0, at), open) : closed(`${text.trimEnd()}${tick}`, open);
    }
    const star = /^\*+/.exec(rest)?.[0];
    if (star !== undefined) {
      const place = open.lastIndexOf(star);
      if (place !== -1 && !/\s/.test(text[at - 1] ?? ' ')) open.splice(place);
      else if (rest.length === star.length) return closed(text.slice(0, at), open);
      else if (!/\s/.test(rest[star.length] ?? ' ')) open.push(star);
      at += star.length;
      continue;
    }
    if (rest.startsWith('[') && !/[\w\]]/.test(text[at - 1] ?? ' ')) {
      const [link] = /^\[[^\]\n]*\]\([^)\s]*\)/.exec(rest) ?? [];
      const [part, words = ''] = /^\[([^\]\n]*)(?:\](?:\([^)\s]*)?)?$/.exec(rest) ?? [];
      if (link !== undefined) at += link.length;
      else if (part !== undefined) text = `${text.slice(0, at)}${words}`;
      else at += 1;
      continue;
    }
    at += 1;
  }
  return closed(text, open);
}

export function settled(text: string): string {
  const lines = text.split('\n');
  const last = lines.at(-1) ?? '';
  const before = lines.slice(0, -1);
  if (fenceOpen(before)) return /^\s*[`~]+\s*$/.test(last) ? before.join('\n') : text;
  if (loneMark.test(last) || /^\s*(?:`{3}|~{3})/.test(last)) return before.join('\n');
  const rows = tableRows(lines);
  const [head = '', line = ''] = lines.slice(lines.length - rows);
  if (rows === 1 || (rows === 2 && !(/^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(line) && cellsOf(line) === cellsOf(head)))) return lines.slice(0, lines.length - rows).join('\n');
  const from = rows > 0 ? lines.length - 1 : Math.max(lines.findLastIndex((value) => value.trim() === '') + 1, lines.findLastIndex((value) => blockStart.test(value)), 0);
  const run = lines.slice(from).join('\n');
  const mark = rows > 0 ? run.slice(0, run.lastIndexOf('|') + 1) : (blockStart.exec(run)?.[0] ?? '');
  const inline = run.slice(mark.length);
  if (rows === 0 && mark !== '' && /^\[[ x]?\]?$/.test(inline)) return before.join('\n');
  const shown = closeMarks(inline);
  return [...lines.slice(0, from), ...(shown.trim() === '' && rows === 0 ? [] : [`${mark}${shown}`])].join('\n');
}
