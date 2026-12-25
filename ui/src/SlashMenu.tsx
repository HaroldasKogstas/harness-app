import type { ReactNode } from 'react';
import type { Draft } from '@harness/protocol/draft';
import { matchRank, type SlashCommand } from '@harness/protocol/slash';
import { Icon } from './icons.tsx';
import { PromptMenu } from './PromptMenu.tsx';
import { filled, spliced, unitText } from './units.ts';

export type MenuCommand = SlashCommand & { skill: boolean; directive?: boolean; template?: string };

export type MenuQuery = { mode: 'start' | 'line' | 'word'; query: string; from: number };

export function menuQuery(draft: Draft): MenuQuery | null {
  const before = unitText(draft.parts).slice(0, draft.cursor);
  const start = /^\/(\S*)$/.exec(before);
  if (start !== null) return { mode: 'start', query: start[1] ?? '', from: 0 };
  const line = /(?:^|\n)[^\S\n]*\/(\S*)$/.exec(before);
  if (line !== null) return { mode: 'line', query: line[1] ?? '', from: before.length - (line[1] ?? '').length - 1 };
  const word = /\s\/(\S*)$/.exec(before);
  if (word !== null) return { mode: 'word', query: word[1] ?? '', from: before.length - (word[1] ?? '').length - 1 };
  return null;
}

export function completed(draft: Draft, query: MenuQuery, name: string): Draft {
  const rest = /^\S+/.exec(unitText(draft.parts).slice(draft.cursor))?.[0] ?? '';
  return filled(draft.parts, query.from, draft.cursor + (matchRank(name, query.query + rest) === null ? 0 : rest.length), `/${name}`);
}

export function templated(draft: Draft, query: MenuQuery, template: string): Draft {
  return { parts: spliced(draft.parts, query.from, draft.cursor, template), cursor: query.from + template.length };
}

export function menuRows(given: readonly MenuCommand[], query: MenuQuery | null, all: boolean): MenuCommand[] {
  const names = new Set<string>();
  const commands = given.filter((command) => !names.has(command.name) && names.add(command.name));
  if (all) return commands;
  if (query === null) return [];
  const offered = (command: MenuCommand): boolean => query.mode === 'start' || command.skill || (query.mode === 'line' && (command.directive === true || command.template !== undefined));
  return commands
    .flatMap((command) => {
      const rank = offered(command) ? matchRank(command.name, query.query) : null;
      return rank === null ? [] : [{ command, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ command }) => command);
}

export function commandMarks(text: string, commands: readonly MenuCommand[]): Array<[number, number]> {
  if (commands.length === 0 || !text.includes('/')) return [];
  const all = new Set(commands.filter((command) => command.directive !== true && command.template === undefined).map((command) => command.name));
  const skills = new Set(commands.filter((command) => command.skill).map((command) => command.name));
  const directives = new Set(commands.filter((command) => command.directive === true).map((command) => command.name));
  const marks: Array<[number, number]> = [];
  const start = /^\/(\S+)/.exec(text);
  if (start !== null && all.has(start[1] ?? '')) marks.push([0, start[0].length]);
  for (const found of text.matchAll(/(?<=\s)\/(\S+)(?=\s|$)/g)) if (skills.has(found[1] ?? '')) marks.push([found.index ?? 0, (found.index ?? 0) + found[0].length]);
  if (directives.size === 0) return marks;
  for (const found of text.matchAll(/^([^\S\n]*)\/(\S+)/gm)) {
    const from = (found.index ?? 0) + (found[1] ?? '').length;
    if (directives.has(found[2] ?? '')) marks.push([from, from + (found[2] ?? '').length + 1]);
  }
  return marks.sort((a, b) => a[0] - b[0]);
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

export function SlashMenu({ rows, selected, soft, footer, onPick, onHover, onDefinition }: { rows: readonly MenuCommand[]; selected: number; soft: boolean; footer?: ReactNode; onPick(index: number): void; onHover(index: number): void; onDefinition?(index: number, at: { x: number; y: number } | null): void }) {
  return (
    <PromptMenu
      label="Commands"
      footer={footer}
      keys={rows.map((row) => row.name)}
      selected={selected}
      soft={soft}
      onPick={onPick}
      onHover={onHover}
      onContext={(index, at) => onDefinition?.(index, at)}
      row={(index) => {
        const row = rows[index] as MenuCommand;
        return (
          <>
            <span className="max-w-[calc(100%-20px-1rem)] flex-none truncate font-mono text-base text-acc2">/{row.name}</span>
            {row.argumentHint !== '' && <span className="slash-hint max-w-1/2 font-mono text-sm break-words text-faint">{row.argumentHint}</span>}
            <span className="slash-line min-w-0 truncate">{row.description}</span>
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
                className={`reach ml-auto flex size-[20px] flex-none items-center justify-center self-center rounded-[2px] text-faint hover:bg-hover hover:text-text ${index === selected ? '' : 'opacity-0 group-hover:opacity-100'}`}
              >
                <Icon name="file" className="size-3" />
              </button>
            )}
          </>
        );
      }}
    />
  );
}
