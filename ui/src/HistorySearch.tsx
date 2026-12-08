import { useEffect, useRef } from 'react';
import { draftText } from '@harness/protocol/draft';
import type { HistoryScope, SearchEntry } from '@harness/protocol/history';
import { useRoomAbove } from './float.ts';
import { Wait } from './Wait.tsx';

export const searchScopes: ReadonlyArray<{ scope: HistoryScope; label: string }> = [
  { scope: 'session', label: 'This Session' },
  { scope: 'project', label: 'This Project' },
  { scope: 'all', label: 'All Projects' },
];

export const nextScope = (scope: HistoryScope): HistoryScope => (scope === 'all' ? 'session' : scope === 'session' ? 'project' : 'all');

const shownMost = 200;

export function found(entries: readonly SearchEntry[], scope: HistoryScope, query: string): SearchEntry[] {
  const wanted = query.toLowerCase();
  const seen = new Set<string>();
  const rows: SearchEntry[] = [];
  for (const entry of entries) {
    if (scope === 'session' ? entry.scope !== 'session' : scope === 'project' && entry.scope === 'all') continue;
    const value = draftText(entry.parts);
    if (!value.toLowerCase().includes(wanted)) continue;
    if (!entry.unsent) {
      if (seen.has(value)) continue;
      seen.add(value);
    }
    rows.push(entry);
    if (rows.length === shownMost) break;
  }
  return rows;
}

export function HistorySearch({
  rows,
  selected,
  scope,
  query,
  draft,
  onQuery,
  onScope,
  onPick,
  loading = false,
}: {
  rows: readonly SearchEntry[];
  selected: number;
  scope: HistoryScope;
  query: string;
  draft: string;
  onQuery(query: string): void;
  onScope(scope: HistoryScope): void;
  onPick(index: number): void;
  loading?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useRoomAbove(frame);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, rows]);
  const row = (index: number, text: string, unsent: boolean) => (
    <div
      key={index}
      role="option"
      aria-selected={index === selected}
      onMouseDown={(event) => {
        event.preventDefault();
        onPick(index);
      }}
      className={`flex items-baseline gap-2 px-3 py-1 text-[13px] ${index === selected ? 'bg-tint text-text' : 'text-muted'}`}
    >
      {index === -1 && <span className="font-mono text-[11px] text-faint">Draft</span>}
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {unsent && <span className="font-mono text-[11px] text-acc2">unsent</span>}
    </div>
  );
  return (
    <div ref={frame} className="absolute right-0 bottom-full left-0 mb-1.5 flex max-h-80 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)">
      <div ref={list} role="listbox" aria-label="Prompt history" className="min-h-0 overflow-y-auto py-1">
        {loading && <Wait text="Reading the Prompt history…" className="px-3 py-1 text-[13px]" />}
        {[...rows.entries()].reverse().map(([index, entry]) => row(index, draftText(entry.parts).replace(/\s+/g, ' '), entry.unsent))}
        {row(-1, draft.replace(/\s+/g, ' '), false)}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-1.5">
        <input
          autoFocus
          aria-label="Search Prompts"
          placeholder="Search Prompts"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none"
        />
        {searchScopes.map((chip) => (
          <button
            key={chip.scope}
            type="button"
            aria-pressed={chip.scope === scope}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onScope(chip.scope)}
            className={`rounded-[3px] border px-1.5 py-0.5 font-mono text-[11px] ${chip.scope === scope ? 'border-acc2 text-acc2' : 'border-line2 text-faint'}`}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
