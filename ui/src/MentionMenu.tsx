import { useEffect, useRef } from 'react';
import type { Draft, DraftPart } from '@harness/protocol/draft';
import type { MentionItem } from '@harness/protocol/mentions';
import { useRoomAbove } from './float.ts';

export type MentionQuery = { query: string; range: string; from: number };

const shownMost = 50;
const chipUnit = '\uFFFC';

const unitsOf = (parts: readonly DraftPart[]): string => parts.map((part) => (part.kind === 'text' ? part.text : chipUnit)).join('');

export function mentionQuery(draft: Draft): MentionQuery | null {
  const before = unitsOf(draft.parts).slice(0, draft.cursor);
  const found = /(?:^|\s)@(?:"([^"\n#]*)|([^\s"#]*))(#L\d+(?:-\d+)?)?$/.exec(before);
  if (found === null) return null;
  const quoted = found[1] !== undefined;
  const query = found[1] ?? found[2] ?? '';
  const range = found[3] ?? '';
  return { query, range, from: before.length - query.length - range.length - (quoted ? 2 : 1) };
}

function score(query: string, label: string): number | null {
  const text = label.toLowerCase();
  const wanted = query.toLowerCase();
  if (wanted === '') return 0;
  const base = text.replace(/\/$/, '').split('/').at(-1) ?? text;
  if (base.startsWith(wanted)) return 0;
  if (base.includes(wanted)) return 1;
  if (text.includes(wanted)) return 2;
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
  return items
    .flatMap((item) => {
      const rank = score(query.query, item.label);
      return rank === null ? [] : [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank || a.item.label.length - b.item.label.length)
    .slice(0, shownMost)
    .map(({ item }) => item);
}

function spliced(parts: readonly DraftPart[], from: number, to: number, insert: string): DraftPart[] {
  const out: DraftPart[] = [];
  const push = (part: DraftPart): void => {
    const last = out.at(-1);
    if (part.kind === 'text' && last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + part.text };
    else if (part.kind !== 'text' || part.text !== '') out.push(part);
  };
  let at = 0;
  let placed = false;
  for (const part of parts) {
    if (part.kind === 'text') {
      push({ kind: 'text', text: part.text.slice(0, Math.max(0, from - at)) });
      if (!placed && from <= at + part.text.length) {
        push({ kind: 'text', text: insert });
        placed = true;
      }
      push({ kind: 'text', text: part.text.slice(Math.max(0, to - at)) });
      at += part.text.length;
    } else {
      if (!placed && from <= at) {
        push({ kind: 'text', text: insert });
        placed = true;
      }
      push(part);
      at += 1;
    }
  }
  if (!placed) push({ kind: 'text', text: insert });
  return out;
}

export function mentioned(draft: Draft, query: MentionQuery, item: MentionItem): Draft {
  const insert = query.range === '' ? item.insert : item.insert.endsWith('"') ? `${item.insert.slice(0, -1)}${query.range}"` : `${item.insert}${query.range}`;
  return { parts: spliced(draft.parts, query.from, draft.cursor, `${insert} `), cursor: query.from + insert.length + 1 };
}

export function MentionMenu({ rows, selected, onPick }: { rows: readonly MentionItem[]; selected: number; onPick(index: number): void }) {
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useRoomAbove(frame);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, rows]);
  return (
    <div ref={frame} className="absolute right-0 bottom-full left-0 mb-1.5 flex max-h-72 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)">
      <div ref={list} role="listbox" aria-label="Files and folders" className="min-h-0 overflow-y-auto py-1">
        {rows.map((row, index) => (
          <div
            key={row.insert}
            role="option"
            aria-selected={index === selected}
            onMouseDown={(event) => {
              event.preventDefault();
              onPick(index);
            }}
            className={`flex items-baseline gap-2 px-3 py-1 text-[13px] ${index === selected ? 'bg-tint text-text' : 'text-muted'}`}
          >
            <span className="font-mono text-[11px] text-faint">{row.kind === 'folder' ? 'dir' : 'file'}</span>
            <span className="min-w-0 truncate font-mono text-[12.5px]">{row.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
