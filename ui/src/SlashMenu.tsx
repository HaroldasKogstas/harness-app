import { useEffect, useRef, type ReactNode } from 'react';
import { draftText, type Draft } from '@harness/protocol/draft';
import { matchRank, type SlashCommand } from '@harness/protocol/slash';
import { useRoomAbove } from './float.ts';
import { Icon } from './icons.tsx';

export type MenuCommand = SlashCommand & { skill: boolean };

export type MenuQuery = { mode: 'start' | 'word'; query: string; from: number };

export function menuQuery(draft: Draft): MenuQuery | null {
  if (draft.parts.some((part) => part.kind === 'paste')) return null;
  const before = draftText(draft.parts).slice(0, draft.cursor);
  const start = /^\/(\S*)$/.exec(before);
  if (start !== null) return { mode: 'start', query: start[1] ?? '', from: 0 };
  const word = /\s\/(\S*)$/.exec(before);
  if (word !== null) return { mode: 'word', query: word[1] ?? '', from: before.length - (word[1] ?? '').length - 1 };
  return null;
}

export function completed(draft: Draft, query: MenuQuery, name: string): Draft {
  const text = draftText(draft.parts);
  const next = `${text.slice(0, query.from)}/${name} ${text.slice(draft.cursor)}`;
  return { parts: [{ kind: 'text', text: next }, ...draft.parts.filter((part) => part.kind === 'file')], cursor: query.from + name.length + 2 };
}

export function menuRows(commands: readonly MenuCommand[], query: MenuQuery | null, all: boolean): MenuCommand[] {
  if (all) return [...commands];
  if (query === null) return [];
  return commands
    .flatMap((command) => {
      const rank = query.mode === 'start' || command.skill ? matchRank(command.name, query.query) : null;
      return rank === null ? [] : [{ command, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ command }) => command);
}

export function commandMarks(text: string, commands: readonly MenuCommand[]): Array<[number, number]> {
  if (commands.length === 0 || !text.includes('/')) return [];
  const all = new Set(commands.map((command) => command.name));
  const skills = new Set(commands.filter((command) => command.skill).map((command) => command.name));
  const marks: Array<[number, number]> = [];
  const start = /^\/(\S+)/.exec(text);
  if (start !== null && all.has(start[1] ?? '')) marks.push([0, start[0].length]);
  for (const found of text.matchAll(/(?<=\s)\/(\S+)(?=\s|$)/g)) if (skills.has(found[1] ?? '')) marks.push([found.index ?? 0, (found.index ?? 0) + found[0].length]);
  return marks;
}

export function MarkedText({ text, marks, at: start = 0 }: { text: string; marks: ReadonlyArray<readonly [number, number]>; at?: number }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [markFrom, markTo] of marks) {
    const from = Math.max(at, markFrom - start);
    const to = Math.min(text.length, markTo - start);
    if (to <= from) continue;
    parts.push(text.slice(at, from), <span key={from} data-command className="text-acc2">{text.slice(from, to)}</span>);
    at = to;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function CommandText({ text, commands }: { text: string; commands: readonly MenuCommand[] }) {
  return <MarkedText text={text} marks={commandMarks(text, commands)} />;
}

export function SlashMenu({ rows, selected, footer, onPick, onDefinition }: { rows: readonly MenuCommand[]; selected: number; footer?: ReactNode; onPick(index: number): void; onDefinition?(index: number, at: { x: number; y: number } | null): void }) {
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useRoomAbove(frame);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, rows]);
  return (
    <div ref={frame} className="absolute right-0 bottom-full left-0 mb-1.5 flex max-h-72 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)">
      <div ref={list} role="listbox" aria-label="Commands" className="min-h-0 overflow-y-auto py-1">
        {rows.map((row, index) => (
          <div
            key={row.name}
            role="option"
            aria-selected={index === selected}
            onMouseDown={(event) => {
              event.preventDefault();
              if (event.button === 0) onPick(index);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              onDefinition?.(index, { x: event.clientX, y: event.clientY });
            }}
            className={`group flex items-baseline gap-2 px-3 py-1 text-[13px] ${index === selected ? 'bg-tint text-text' : 'text-muted'}`}
          >
            <span className="font-mono text-[12.5px] text-acc2">/{row.name}</span>
            {row.argumentHint !== '' && <span className="font-mono text-[11.5px] text-faint">{row.argumentHint}</span>}
            <span className="min-w-0 truncate">{row.description}</span>
            {onDefinition !== undefined && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Show the definition of /${row.name}`}
                title="Show definition"
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  onDefinition(index, null);
                }}
                className={`ml-auto flex size-[20px] flex-none items-center justify-center self-center rounded-[2px] text-faint hover:bg-hover hover:text-text ${index === selected ? '' : 'opacity-0 group-hover:opacity-100'}`}
              >
                <Icon name="file" className="size-3" />
              </button>
            )}
          </div>
        ))}
      </div>
      {footer !== undefined && <div className="border-t border-line px-3 py-1.5 text-[12px] text-faint">{footer}</div>}
    </div>
  );
}
