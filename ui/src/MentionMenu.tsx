import type { Draft } from '@harness/protocol/draft';
import type { MentionItem } from '@harness/protocol/mentions';
import { Icon } from './icons.tsx';
import { PromptMenu } from './PromptMenu.tsx';
import { filled, unitText } from './units.ts';

export type MentionQuery = { query: string; range: string; from: number };

const shownMost = 50;

export function mentionQuery(draft: Draft): MentionQuery | null {
  const before = unitText(draft.parts).slice(0, draft.cursor);
  const found = /(?:^|\s)@(?:"([^"\n#]*)|([^\s"#]*))(#L\d+(?:-\d+)?)?$/.exec(before);
  if (found === null) return null;
  const quoted = found[1] !== undefined;
  const query = found[1] ?? found[2] ?? '';
  const range = found[3] ?? '';
  return { query, range, from: before.length - query.length - range.length - (quoted ? 2 : 1) };
}

const lowered = new WeakMap<readonly MentionItem[], string[]>();

function lowerLabels(items: readonly MentionItem[]): string[] {
  const known = lowered.get(items);
  if (known !== undefined) return known;
  const labels = items.map((item) => item.label.toLowerCase());
  lowered.set(items, labels);
  return labels;
}

function score(wanted: string, text: string): number | null {
  if (wanted === '') return 0;
  const found = text.lastIndexOf(wanted);
  const base = text.lastIndexOf('/', text.length - 2) + 1;
  if (found >= 0) return text.startsWith(wanted, base) ? 0 : found >= base ? 1 : 2;
  let at = 0;
  for (const char of wanted) {
    at = text.indexOf(char, at);
    if (at < 0) return null;
    at++;
  }
  return 3;
}

export function mentionRows(items: readonly MentionItem[], query: MentionQuery | null): MentionItem[] {
  if (query === null) return [];
  const labels = lowerLabels(items);
  const wanted = query.query.toLowerCase();
  const found: Array<{ item: MentionItem; rank: number }> = [];
  for (let index = 0; index < items.length; index++) {
    const rank = score(wanted, labels[index] ?? '');
    if (rank !== null) found.push({ item: items[index] as MentionItem, rank });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.item.label.length - b.item.label.length)
    .slice(0, shownMost)
    .map(({ item }) => item);
}

export function mentioned(draft: Draft, query: MentionQuery, item: MentionItem): Draft {
  const insert = query.range === '' ? item.insert : item.insert.endsWith('"') ? `${item.insert.slice(0, -1)}${query.range}"` : `${item.insert}${query.range}`;
  const rest = /^[^\s"#\uFFFC]+/.exec(unitText(draft.parts).slice(draft.cursor))?.[0] ?? '';
  const whole = query.range === '' && item.label.toLowerCase().includes(`${query.query}${rest}`.toLowerCase());
  return filled(draft.parts, query.from, draft.cursor + (whole ? rest.length : 0), insert);
}

export function MentionMenu({ rows, selected, soft, onPick, onHover }: { rows: readonly MentionItem[]; selected: number; soft: boolean; onPick(index: number): void; onHover(index: number): void }) {
  return (
    <PromptMenu
      label="Files and folders"
      keys={rows.map((row) => row.insert)}
      selected={selected}
      soft={soft}
      onPick={onPick}
      onHover={onHover}
      row={(index) => <MentionRow item={rows[index]} />}
    />
  );
}

function MentionRow({ item }: { item: MentionItem | undefined }) {
  if (item === undefined) return null;
  const path = item.label.replace(/\/$/, '');
  const name = path.lastIndexOf('/') + 1;
  return (
    <>
      <Icon name={item.kind === 'folder' ? 'folder' : 'file'} className="size-3.5 flex-none self-center text-faint" />
      <span className="min-w-12 flex-[0_1_auto] truncate font-mono text-base">{path.slice(name)}</span>
      {name > 0 && <span className="min-w-0 flex-[0_1000_auto] truncate text-sm text-faint">{path.slice(0, name - 1)}</span>}
    </>
  );
}
