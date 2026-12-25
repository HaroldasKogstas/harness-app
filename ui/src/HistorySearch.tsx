import { useEffect, useRef } from 'react';
import { draftText, fileNames } from '@harness/protocol/draft';
import type { HistoryScope, SearchEntry } from '@harness/protocol/history';
import { ago, fullTime } from '@harness/protocol/when';
import { usePhone } from './compact/mode.ts';
import { Marked } from './controls.tsx';
import { useRoomAbove } from './float.ts';
import { Icon } from './icons.tsx';
import { Wait } from './Wait.tsx';

export const searchScopes: ReadonlyArray<{ scope: HistoryScope; label: string }> = [
  { scope: 'session', label: 'This Session' },
  { scope: 'project', label: 'This Project' },
  { scope: 'all', label: 'All Projects' },
];

export function nextScope(scope: HistoryScope, ofSession: boolean): HistoryScope {
  if (scope === 'all') return ofSession ? 'session' : 'project';
  return scope === 'session' ? 'project' : 'all';
}

const shownMost = 200;

const startShown = 60;

function excerpt(text: string, query: string): { text: string; at: number } {
  const at = query === '' ? -1 : text.toLowerCase().indexOf(query.toLowerCase());
  if (at < startShown) return { text, at };
  const from = text.lastIndexOf(' ', at - startShown / 3) + 1;
  return { text: `…${text.slice(from)}`, at: at - from + 1 };
}

const wordsOf = (entry: SearchEntry): string => (draftText(entry.parts).trim() === '' ? fileNames(entry.parts) : draftText(entry.parts));

export function found(entries: readonly SearchEntry[], scope: HistoryScope, query: string): SearchEntry[] {
  const wanted = query.toLowerCase();
  const seen = new Set<string>();
  const rows: SearchEntry[] = [];
  for (const entry of entries) {
    if (scope === 'session' ? entry.scope !== 'session' : scope === 'project' && entry.scope === 'all') continue;
    const value = wordsOf(entry);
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
  onHover,
  loading = false,
  ofSession,
}: {
  rows: readonly SearchEntry[];
  selected: number;
  scope: HistoryScope;
  query: string;
  draft: string;
  onQuery(query: string): void;
  onScope(scope: HistoryScope): void;
  onPick(index: number): void;
  onHover(index: number): void;
  loading?: boolean;
  ofSession: boolean;
}) {
  const phone = usePhone();
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useRoomAbove(frame);
  useEffect(() => {
    if (hovered.current !== selected) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    hovered.current = -2;
  }, [selected, rows.length, query]);
  const hovered = useRef(-2);
  const row = (index: number, whole: string, entry: SearchEntry | null) => {
    const { text, at } = excerpt(whole, entry === null ? '' : query);
    return (
    <div
      key={index}
      role="option"
      aria-selected={index === selected}
      onMouseDown={(event) => {
        event.preventDefault();
        if (event.button === 0) onPick(index);
      }}
      onMouseMove={() => {
        if (index === selected) return;
        hovered.current = index;
        onHover(index);
      }}
      title={entry === null ? 'Back to the text of the box' : fullTime(entry.time)}
      className={`flex cursor-pointer items-baseline gap-2 px-3 py-1 text-base ${index === selected ? 'bg-tint text-text' : 'text-muted'}`}
    >
      {index === -1 && <span className="font-mono text-xs text-faint">Draft</span>}
      <span className={`min-w-0 flex-1 truncate ${text === '' ? 'text-faint' : ''}`}>{text === '' ? 'empty' : <Marked text={text} spans={at < 0 ? [] : [[at, at + query.length]]} />}</span>
      {entry?.unsent === true && <span className="font-mono text-xs text-acc2">unsent</span>}
      {entry !== null && <span className="w-7 flex-none text-right font-mono text-xs text-faint">{ago(entry.time)}</span>}
    </div>
    );
  };
  return (
    <div ref={frame} className="prompt-menu absolute right-0 bottom-full left-0 z-20 mb-1.5 flex max-h-80 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)">
      <div ref={list} role="listbox" aria-label="Prompt history" className="min-h-0 overflow-y-auto py-1">
        {loading && <Wait text="Reading the Prompt history…" className="px-3 py-1 text-base" />}
        {[...rows.entries()].reverse().map(([index, entry]) => row(index, wordsOf(entry).replace(/\s+/g, ' '), entry))}
        {!loading && rows.length === 0 && <p className="px-3 py-1 text-base text-faint">No Prompt has this text</p>}
        {row(-1, draft.replace(/\s+/g, ' '), null)}
      </div>
      <div className="prompt-find flex items-center gap-2 border-t border-line px-3 py-1.5">
        <label className={phone ? 'sheet-find' : 'contents'}>
          {phone && <Icon name="search" className="flex-none text-faint" />}
          <input
            autoFocus
            aria-label="Search Prompts"
            placeholder="Search Prompts"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-text outline-none"
          />
        </label>
        {searchScopes.filter((chip) => ofSession || chip.scope !== 'session').map((chip) => (
          <button
            key={chip.scope}
            type="button"
            aria-pressed={chip.scope === scope}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onScope(chip.scope)}
            className={`rounded-[3px] border px-1.5 py-0.5 font-mono text-xs ${chip.scope === scope ? 'border-acc2 text-acc2' : 'border-line2 text-faint'}`}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
