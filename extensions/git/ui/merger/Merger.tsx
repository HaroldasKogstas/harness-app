import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GitOperationView, z } from '@harness/extension-api';
import type { Conflict } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { confirm } from '../confirm.tsx';
import { plans4 } from '../dialog/plans.ts';
import { errorText, sizeText } from '../FileList.tsx';
import { OperationFailure } from '../dialog/parts.tsx';
import { sideNotes } from '../merge/facts.ts';
import { usePagePlace } from '../place.ts';
import { Split, type Pane } from '../Split.tsx';
import { ExternalMerge } from './External.tsx';
import { buildResult, choiceOf, joinLines, keepEnds, linesOf, parseConflicts, type Choice, type ConflictChunk, type Order, type Parsed } from './parse.ts';

export type Loaded = z.output<typeof Conflict>;
type Column = 'ours' | 'result' | 'theirs';

const sideLooks = { ours: 'bg-acc/10', theirs: 'bg-acc2/10' } as const;
const markLooks = { ours: 'bg-acc', theirs: 'bg-acc2' } as const;
const sidesPane: Pane = { key: 'merger.sides', label: 'Height of the two sides', sized: 'first', unit: 'share', initial: 0.5, least: 120, restLeast: 120 };

export function reportOperation(answer: { operation: GitOperationView }): boolean {
  return answer.operation.state === 'done';
}

export async function keepsEdits(region: RegionProps, paths: readonly string[], action: string): Promise<boolean> {
  const { edited } = await region.api.call('conflictEdits', { repo: region.page.repo ?? '', paths: [...paths] });
  return edited.length > 0 && !(await confirm(plans4.overwriteEdits(edited, action)));
}

const wrapped = 'whitespace-pre-wrap [overflow-wrap:anywhere]';

const shown = (line: string): string => line.replace(/\r?\n$/, '');

function SameCell({ lines, from }: { lines: readonly string[]; from: number }) {
  return (
    <div className="min-w-0">
      {lines.map((line, at) => (
        <div key={at} className="flex min-w-0">
          <span aria-hidden="true" className="w-10 flex-none select-none pr-2 text-right text-faint">
            {from + at}
          </span>
          <pre className={`min-w-0 flex-1 text-muted ${wrapped}`}>{shown(line)}</pre>
        </div>
      ))}
    </div>
  );
}

type GridProps = {
  api: GitUi;
  parsed: Parsed;
  choices: readonly Choice[];
  columns: readonly Column[];
  names: { ours: string; theirs: string };
  notes: { ours: string; theirs: string };
  eol: string;
  current: number;
  locked: boolean;
  onCurrent(index: number): void;
  onGo(index: number): void;
  onChoice(index: number, choice: Choice): void;
};

function withSide(choice: Choice, side: 'ours' | 'theirs', lines: readonly number[]): Choice {
  const base = choice !== null && !('typed' in choice) ? choice : { ours: [], theirs: [], theirsFirst: false };
  const next = { ...base, [side]: [...lines].sort((a, b) => a - b) };
  return next.ours.length === 0 && next.theirs.length === 0 ? null : next;
}

function toggled(choice: Choice, side: 'ours' | 'theirs', line: number, on: boolean): Choice {
  const now = choice !== null && !('typed' in choice) ? choice[side] : [];
  return withSide(choice, side, on ? [...now.filter((item) => item !== line), line] : now.filter((item) => item !== line));
}

function SideBlock({ api, conflict, index, side, choice, name, locked, onChoice }: { api: GitUi; conflict: ConflictChunk; index: number; side: 'ours' | 'theirs'; choice: Choice; name: string; locked: boolean; onChoice(choice: Choice): void }) {
  const picked = choice !== null && !('typed' in choice) ? choice[side] : [];
  const lines = conflict[side];
  const all = lines.length > 0 && picked.length === lines.length;
  return (
    <div className={sideLooks[side]}>
      <api.Checkbox
        checked={all}
        disabled={locked || lines.length === 0}
        label={`All lines of ${name} in conflict ${index + 1}`}
        onChange={(on) => onChoice(withSide(choice, side, on ? lines.map((_, at) => at) : []))}
        className={`flex h-6 min-w-0 px-2 font-sans text-sm text-muted ${locked ? 'opacity-100' : 'hover:bg-hover'}`}
      >
        <span className="truncate">
          Conflict {index + 1}: {name}
        </span>
        {lines.length === 0 && <span className="text-faint">no lines</span>}
      </api.Checkbox>
      {lines.map((line, at) => (
        <api.Checkbox
          key={at}
          checked={picked.includes(at)}
          disabled={locked}
          label={`Line ${at + 1} of ${name} in conflict ${index + 1}`}
          onChange={(on) => onChoice(toggled(choice, side, at, on))}
          className={`flex min-w-0 items-start pl-[18px] [&>.toggle]:mt-0.5 ${locked ? 'opacity-100' : 'hover:bg-hover'}`}
        >
          <span className={`min-w-0 flex-1 text-text ${wrapped}`}>{shown(line)}</span>
        </api.Checkbox>
      ))}
    </div>
  );
}

function ResultBlock({ api, conflict, index, choice, names, eol, onChoice }: { api: GitUi; conflict: ConflictChunk; index: number; choice: Choice; names: { ours: string; theirs: string }; eol: string; onChoice(choice: Choice): void }) {
  const orders: Array<[Order, string[]]> = [
    ['ours', [names.ours]],
    ['theirs', [names.theirs]],
    ['ours-theirs', [names.ours, names.theirs]],
    ['theirs-ours', [names.theirs, names.ours]],
  ];
  const edited = useRef(false);
  const lines = linesOf(conflict, choice, eol);
  const typed = choice !== null && 'typed' in choice;
  const source = (line: number): 'ours' | 'theirs' | null => {
    if (choice === null || 'typed' in choice) return null;
    const first = choice.theirsFirst ? choice.theirs.length : choice.ours.length;
    return (line < first) !== choice.theirsFirst ? 'ours' : 'theirs';
  };
  return (
    <div className={`@container/result ${choice === null ? 'border border-dashed border-red bg-red/7' : 'border border-line bg-raised'}`}>
      <div className="flex flex-wrap items-center gap-1 px-2 py-0.5 font-sans text-sm">
        <span className={`mr-2 ${choice === null ? 'text-red' : 'text-green'}`}>
          Conflict {index + 1}
          {choice === null ? ': not resolved' : ''}
        </span>
        {orders.map(([order, sides]) => (
          <button key={order} type="button" aria-label={sides.join(', then ')} title={`Take ${sides.join(', then ')}`} onClick={() => onChoice(choiceOf(conflict, order))} className="btn btn-secondary h-6 max-w-72 gap-0 px-2 text-sm @max-[480px]/result:max-w-36">
            {sides.map((name, at) => (
              <Fragment key={name}>
                {at > 0 && <span className="flex-none whitespace-pre">, then </span>}
                <span className={name.length > 10 ? 'truncate' : 'flex-none'}>{name}</span>
              </Fragment>
            ))}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={typed}
          onClick={() => {
            edited.current = true;
            onChoice({ typed: joinLines(lines ?? [...conflict.ours, ...conflict.theirs], eol).replace(/\r\n/g, '\n') });
          }}
          className="btn btn-secondary h-6 px-2 text-sm"
        >
          Edit
        </button>
        {choice !== null && (
          <button type="button" onClick={() => onChoice(null)} className="btn btn-secondary h-6 px-2 text-sm">
            Undo
          </button>
        )}
      </div>
      {typed ? (
        <textarea
          ref={(field) => {
            if (field === null || !edited.current) return;
            edited.current = false;
            field.focus();
          }}
          aria-label={`Text of conflict ${index + 1}`}
          value={choice.typed}
          rows={2}
          spellCheck={false}
          onChange={(event) => onChoice({ typed: event.target.value })}
          className="field field-sizing-content block w-full resize-y rounded-none font-mono text-sm"
        />
      ) : lines === null ? (
        <p className="px-2 pb-1 font-sans text-sm text-muted">Tick lines of a side, take a side, or edit the text.</p>
      ) : lines.length === 0 ? (
        <p className="px-2 pb-1 font-sans text-sm text-faint">No lines</p>
      ) : (
        lines.map((line, at) => {
          const from = source(at);
          return (
            <pre key={at} className={`pl-[39px] text-text ${wrapped} ${from === null ? '' : sideLooks[from]}`}>
              {shown(line)}
            </pre>
          );
        })
      )}
    </div>
  );
}

function MarkRail({ box, count, choices, onPick }: { box: { current: HTMLElement | null }; count: number; choices: readonly Choice[]; onPick(index: number): void }) {
  const [marks, setMarks] = useState<Array<{ top: number; height: number }>>([]);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = (): void => {
      const total = Math.max(1, element.scrollHeight);
      setMarks(
        [...element.querySelectorAll<HTMLElement>('[data-conflict]')]
          .filter((item, at, all) => all.findIndex((other) => other.dataset.conflict === item.dataset.conflict) === at)
          .map((item) => ({ top: (item.offsetTop / total) * 100, height: Math.max(0.6, (item.offsetHeight / total) * 100) })),
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild !== null) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [box, count, choices]);
  return (
    <div aria-hidden="true" className="relative w-2 flex-none bg-well">
      {marks.map((mark, index) => (
        <span key={index} onClick={() => onPick(index)} style={{ top: `${mark.top}%`, height: `${mark.height}%` }} className={`absolute inset-x-0 min-h-1 cursor-pointer ${choices[index] === null || choices[index] === undefined ? 'bg-red' : 'bg-green'}`} />
      ))}
    </div>
  );
}

function ColumnHead({ column, name, note }: { column: Column; name: string; note: string }) {
  return (
    <div className="sticky top-0 z-10 flex h-7 flex-none items-center gap-2 border-b border-line bg-raised px-3 font-sans text-sm shadow-[0_-1px_0_var(--raised)]">
      <span aria-hidden="true" className={`size-2 flex-none rounded-full ${column === 'result' ? 'bg-green' : markLooks[column]}`} />
      <span className="truncate font-semibold text-text">{name}</span>
      <span className="flex-none text-faint">{note}</span>
    </div>
  );
}

function Grid({ api, parsed, choices, columns, names, notes, eol, current, locked, onCurrent, onGo, onChoice }: GridProps) {
  const box = useRef<HTMLDivElement>(null);
  let index = 0;
  const numbers = { ours: 1, theirs: 1, result: 1 };
  const rows: ReactNode[] = [];
  for (const [at, chunk] of parsed.chunks.entries()) {
    if (chunk.kind === 'same') {
      const from = { ...numbers };
      for (const column of columns) numbers[column] += chunk.lines.length;
      rows.push(columns.map((column) => <SameCell key={`${at}-${column}`} lines={chunk.lines} from={from[column]} />));
      continue;
    }
    const mine = index++;
    const choice = choices[mine] ?? null;
    numbers.ours += chunk.ours.length;
    numbers.theirs += chunk.theirs.length;
    numbers.result += linesOf(chunk, choice, eol)?.length ?? 0;
    rows.push(
      columns.map((column) => (
        <div key={`${at}-${column}`} data-conflict={mine} onMouseDown={() => onCurrent(mine)} className={`min-w-0 ${mine === current ? 'outline outline-1 -outline-offset-1 outline-acc' : ''}`}>
          {column === 'result' ? (
            <ResultBlock api={api} conflict={chunk} index={mine} choice={choice} names={names} eol={eol} onChoice={(next) => onChoice(mine, next)} />
          ) : (
            <SideBlock api={api} conflict={chunk} index={mine} side={column} choice={choice} name={names[column]} locked={locked} onChoice={(next) => onChoice(mine, next)} />
          )}
        </div>
      )),
    );
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div ref={box} data-merger-pane={columns.length} className="relative min-h-0 min-w-0 flex-1 overflow-auto font-mono text-sm leading-[18px]">
        <div className="grid pb-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
          {columns.map((column) => (
            <ColumnHead key={column} column={column} name={column === 'result' ? 'Result' : names[column]} note={column === 'result' ? '' : notes[column]} />
          ))}
          {rows}
        </div>
      </div>
      <MarkRail box={box} count={parsed.conflicts.length} choices={choices} onPick={onGo} />
    </div>
  );
}

function WholeEditor({ text, start, onChange }: { text: string; start: number; onChange(text: string): void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.setSelectionRange(start, start);
    field.current?.blur();
    field.current?.focus();
  }, []);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ColumnHead column="result" name="Result" note="" />
      <textarea
        ref={field}
        aria-label="Text of the result"
        value={text}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        className="field min-h-0 min-w-0 flex-1 resize-none rounded-none border-0 font-mono text-sm leading-[18px]"
      />
    </div>
  );
}

function scrollToConflict(root: HTMLElement | null, index: number): void {
  for (const element of root?.querySelectorAll<HTMLElement>(`[data-conflict="${index}"]`) ?? []) element.scrollIntoView({ block: 'center' });
}

function placeIn(from: HTMLElement, to: HTMLElement): number {
  const end = to.scrollHeight - to.clientHeight;
  if (from.scrollTop <= 0) return 0;
  if (from.scrollTop >= from.scrollHeight - from.clientHeight - 1) return end;
  const cells = (pane: HTMLElement): HTMLElement[] => ([...(pane.firstElementChild?.children ?? [])] as HTMLElement[]).filter((_, at) => at % Number(pane.dataset.mergerPane) === 0).slice(1);
  const middle = from.scrollTop + from.clientHeight / 2;
  const all = cells(from);
  const at = all.findIndex((cell) => cell.offsetTop + cell.offsetHeight > middle);
  const cell = all[at];
  const other = cells(to)[at];
  if (cell === undefined || other === undefined) return end;
  return other.offsetTop + ((middle - cell.offsetTop) / Math.max(1, cell.offsetHeight)) * other.offsetHeight - to.clientHeight / 2;
}

function useOneScroll(root: { current: HTMLElement | null }, on: boolean): void {
  useEffect(() => {
    const [top, bottom] = on ? (root.current?.querySelectorAll<HTMLElement>('[data-merger-pane]') ?? []) : [];
    if (top === undefined || bottom === undefined) return;
    const set = new Map<HTMLElement, number>();
    const follow = (from: HTMLElement, to: HTMLElement) => (): void => {
      if (Math.abs((set.get(from) ?? -10) - from.scrollTop) < 2) return;
      set.delete(from);
      to.scrollTop = placeIn(from, to);
      set.set(to, to.scrollTop);
    };
    const down = follow(top, bottom);
    const up = follow(bottom, top);
    top.addEventListener('scroll', down, { passive: true });
    bottom.addEventListener('scroll', up, { passive: true });
    return () => {
      top.removeEventListener('scroll', down);
      bottom.removeEventListener('scroll', up);
    };
  }, [root, on]);
}

const openEnd = (text: string | null | undefined): boolean => text !== null && text !== undefined && text !== '' && !text.endsWith('\n');

export function TextMerger({ region, path, data, onClose, onReload }: { region: RegionProps; path: string; data: Loaded; onClose(): void; onReload(): void }) {
  const { api } = region;
  const repo = region.page.repo ?? '';
  const layout = api.useSetting('mergerLayout');
  const parsed = useMemo(() => parseConflicts(data.result ?? '', { ours: openEnd(data.ours?.text), theirs: openEnd(data.theirs?.text) }), [data.result]);
  const eol = data.crlf ? '\r\n' : '\n';
  const [choices, setChoices] = useState<Choice[]>(() => parsed.conflicts.map(() => null));
  const [whole, setWhole] = useState<string | null>(null);
  const [past, setPast] = useState<ReadonlyArray<{ choices: readonly Choice[]; whole: string | null; typing: string | null }>>([]);
  const [current, setCurrent] = useState(0);
  const [failed, setFailed] = useState<GitOperationView | null>(null);
  const [external, setExternal] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const result = whole ?? buildResult(parsed, choices, eol);
  const left = whole === null ? choices.filter((choice) => choice === null).length : parseConflicts(whole.replace(/\r?\n/g, eol)).conflicts.length;
  const total = parsed.conflicts.length;
  const dirty = whole !== null || choices.some((choice) => choice !== null);
  const latest = useRef({ current, total });
  latest.current = { current, total };
  const go = (index: number): void => {
    const next = Math.min(Math.max(0, index), Math.max(0, total - 1));
    setCurrent(next);
    scrollToConflict(root.current, next);
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const open = (): boolean => root.current?.isConnected === true && whole === null;
    const offs = [
      registerCommand('next-change', { when: open, run: () => goRef.current(latest.current.current + 1) }),
      registerCommand('previous-change', { when: open, run: () => goRef.current(latest.current.current - 1) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [whole === null]);
  useEffect(() => root.current?.focus(), []);
  useOneScroll(root, layout !== 'three-columns' && whole === null);
  useEffect(() => {
    if (total > 0) scrollToConflict(root.current, latest.current.current);
  }, [total, layout]);
  const keep = (typing: string | null): void => setPast((all) => (typing !== null && all.at(-1)?.typing === typing ? all : [...all, { choices, whole, typing }]));
  const undo = (): void => {
    const last = past.at(-1);
    if (last === undefined) return;
    setPast(past.slice(0, -1));
    setChoices([...last.choices]);
    setWhole(last.whole);
  };
  const setChoice = (index: number, choice: Choice): void => {
    const before = choices[index] ?? null;
    keep(choice !== null && 'typed' in choice && before !== null && 'typed' in before ? `conflict-${index}` : null);
    setChoices((all) => all.map((item, at) => (at === index ? choice : item)));
  };
  const typeWhole = (text: string): void => {
    keep('whole');
    setWhole(text);
  };
  const toggleWhole = (): void => {
    keep(null);
    setWhole(whole === null ? result.replace(/\r\n/g, '\n') : null);
  };
  const takeAll = (side: 'ours' | 'theirs'): void => {
    keep(null);
    setWhole(null);
    setChoices(parsed.conflicts.map((conflict) => choiceOf(conflict, side)));
  };
  const close = async (): Promise<void> => {
    if (dirty && !(await confirm({ title: 'Close the conflict resolver?', items: [{ text: path }], note: 'Your picks and edits of this file are lost.', confirm: 'Close' }))) return;
    onClose();
  };
  const saving = useRef(false);
  const resolve = async (): Promise<void> => {
    if (saving.current) return;
    saving.current = true;
    setFailed(null);
    try {
      const text = whole === null ? result : keepEnds(data.result ?? '', whole, eol);
      let answer = await api.call('conflictSave', { repo, path, text, was: data.result });
      if ('changed' in answer) {
        if (!(await confirm(plans4.changedOnDisk(path)))) return;
        answer = await api.call('conflictSave', { repo, path, text });
        if ('changed' in answer) return;
      }
      if (answer.operation.state === 'done') onClose();
      else setFailed(answer.operation);
    } catch (error) {
      api.notice(errorText(error));
    } finally {
      saving.current = false;
    }
  };
  const start = buildResult({ ...parsed, chunks: parsed.chunks.slice(0, parsed.chunks.findIndex((chunk) => chunk === parsed.conflicts[current])) }, choices, eol).replace(/\r\n/g, '\n').length;
  const sides: Column[] = ['ours', 'theirs'];
  const notes = sideNotes(repo);
  const body =
    layout === 'three-columns' ? (
      whole === null ? (
        <Grid api={api} parsed={parsed} choices={choices} columns={['ours', 'result', 'theirs']} names={data.names} notes={notes} eol={eol} current={current} locked={false} onCurrent={setCurrent} onGo={go} onChoice={setChoice} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <Grid api={api} parsed={parsed} choices={choices} columns={['ours']} names={data.names} notes={notes} eol={eol} current={current} locked onCurrent={setCurrent} onGo={go} onChoice={setChoice} />
          <WholeEditor text={whole} start={start} onChange={typeWhole} />
          <Grid api={api} parsed={parsed} choices={choices} columns={['theirs']} names={data.names} notes={notes} eol={eol} current={current} locked onCurrent={setCurrent} onGo={go} onChoice={setChoice} />
        </div>
      )
    ) : (
      <Split
        api={api}
        pane={sidesPane}
        row={false}
        className="flex-1"
        first={<Grid api={api} parsed={parsed} choices={choices} columns={sides} names={data.names} notes={notes} eol={eol} current={current} locked={whole !== null} onCurrent={setCurrent} onGo={go} onChoice={setChoice} />}
        second={whole === null ? <Grid api={api} parsed={parsed} choices={choices} columns={['result']} names={data.names} notes={notes} eol={eol} current={current} locked={false} onCurrent={setCurrent} onGo={go} onChoice={setChoice} /> : <WholeEditor text={whole} start={start} onChange={typeWhole} />}
      />
    );
  return (
    <div ref={root} tabIndex={-1} className="@container/merger flex min-h-0 flex-1 flex-col outline-none" onKeyDown={(event) => {
      const back = event.key.toLowerCase() === 'z' && event.ctrlKey && !event.shiftKey && !event.altKey && !(event.target instanceof HTMLTextAreaElement);
      const save = event.key === 'Enter' && event.ctrlKey && !event.shiftKey && !event.altKey;
      if (event.key !== 'Escape' && !back && !save) return;
      event.preventDefault();
      event.stopPropagation();
      if (back) undo();
      else if (!save) void close();
      else if (left === 0) void resolve();
    }}>
      <div className="flex h-9 flex-none items-center gap-2 border-b border-line px-3">
        <span className="flex-none text-base font-semibold text-text">Conflict resolver</span>
        <span className="min-w-0 truncate font-mono text-sm text-muted">{path}</span>
        <span data-testid="conflicts-left" className={`flex-none text-sm ${left === 0 ? 'text-green' : 'text-red'}`}>
          {left === 0 ? 'No conflicts left' : whole === null ? `${left} of ${total} ${total === 1 ? 'conflict' : 'conflicts'} left` : `${left} ${left === 1 ? 'conflict' : 'conflicts'} left`}
        </span>
        <span className="flex-1" />
        <button type="button" onClick={() => void close()} className="btn btn-secondary h-7">
          Close
        </button>
        <api.BusyButton className="btn btn-primary h-7" disabled={left > 0} title={left > 0 ? 'Resolve each conflict first' : 'Write the result and mark the file as resolved (Ctrl+Enter)'} busyText="Resolve…" onClick={resolve}>
          Resolve
        </api.BusyButton>
      </div>
      <div role="toolbar" aria-label="Conflict resolver tools" className="flex flex-none items-center gap-2 border-b border-line px-3 py-1 @max-[760px]/merger:flex-wrap">
        <button type="button" disabled={whole !== null || current <= 0} onClick={() => go(current - 1)} className="btn btn-secondary h-7 flex-none" title="Previous conflict">
          Previous
        </button>
        <button type="button" disabled={whole !== null || current >= total - 1} onClick={() => go(current + 1)} className="btn btn-secondary h-7 flex-none" title="Next conflict">
          Next
        </button>
        <button type="button" disabled={past.length === 0} onClick={undo} className="btn btn-secondary h-7 flex-none" title="Undo the last pick or edit (Ctrl+Z)">
          Undo
        </button>
        {(['ours', 'theirs'] as const).map((side) => (
          <button key={side} type="button" disabled={total === 0} title={`Take ${data.names[side]} for each conflict of this file`} onClick={() => takeAll(side)} className={`btn btn-secondary h-7 max-w-64 ${data.names[side].length > 16 ? 'min-w-24' : 'flex-none'}`}>
            <span className="truncate">Take all of {data.names[side]}</span>
          </button>
        ))}
        <button type="button" aria-pressed={whole !== null} onClick={toggleWhole} className="btn btn-secondary h-7 flex-none" title={whole === null ? 'Type in the whole result' : 'Go back to the picks. Undo brings the typed text back.'}>
          {whole === null ? 'Edit the result' : 'Back to the picks'}
        </button>
        <button type="button" onClick={() => api.setSetting('mergerLayout', layout === 'three-columns' ? 'two-over-one' : 'three-columns')} className="btn btn-secondary h-7 flex-none" title="Layout of the conflict resolver">
          {layout === 'three-columns' ? 'Result below' : 'Result in the middle'}
        </button>
        <button type="button" onClick={() => setExternal(true)} className="btn btn-secondary h-7 flex-none">
          External tool
        </button>
      </div>
      {failed !== null && (
        <div className="flex-none border-b border-line px-3 py-1">
          <OperationFailure view={failed} />
        </div>
      )}
      {body}
      {external && <ExternalMerge region={region} path={path} onClose={() => setExternal(false)} onEnd={(resolved) => (resolved ? onClose() : dirty ? undefined : onReload())} />}
    </div>
  );
}

function SideCard({ api, side, data, note, path, onPick }: { api: GitUi; side: 'ours' | 'theirs'; data: Loaded; note: string; path: string; onPick(side: 'ours' | 'theirs'): Promise<void> }) {
  const found = data[side];
  const name = data.names[side];
  const other = data[side === 'ours' ? 'theirs' : 'ours'];
  const blob = found?.blob ?? null;
  let body: ReactNode;
  if (found === null) body = <p className="text-muted">{other === null ? 'No file on this side.' : `${name} deleted the file.`}</p>;
  else if (data.kind === 'submodule') body = <p className="font-mono text-text">Submodule commit {found.sha?.slice(0, 7) ?? ''}</p>;
  else if (blob !== null && (data.kind === 'image' || (data.kind === 'lfs' && /\.(png|jpe?g|gif|bmp|webp|ico)$/i.test(path) && blob.lfs?.here === true)))
    body = (
      <figure className="flex flex-col items-center gap-1">
        <img src={blob.url} alt={`${path} on ${name}`} className="max-h-[50vh] max-w-full object-contain" />
        <figcaption className="text-sm text-muted">{sizeText(blob.size)}</figcaption>
      </figure>
    );
  else if (blob !== null)
    body = (
      <p className="text-muted">
        {data.kind === 'lfs' ? `Git LFS file, ${sizeText(blob.size)}${blob.lfs?.here === true ? '' : ', not downloaded'}` : `Binary file, ${sizeText(blob.size)}`}
        {blob.lfs !== null && <span className="block font-mono text-xs text-faint">{blob.lfs.oid.slice(0, 16)}</span>}
      </p>
    );
  else body = <pre className="max-h-full overflow-auto whitespace-pre rounded-[3px] bg-well p-2 font-mono text-sm text-text">{(found.text ?? '').split('\n').slice(0, 400).join('\n')}</pre>;
  return (
    <section aria-label={name} className="flex min-w-0 flex-1 flex-col gap-2 rounded-[4px] border border-line bg-raised p-3">
      <header className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2 flex-none rounded-full ${markLooks[side]}`} />
        <span className="truncate text-base font-semibold text-text">{name}</span>
        <span className="flex-none text-sm text-faint">{note}</span>
        <api.BusyButton className="btn btn-secondary ml-auto h-7 flex-none" busyText="Resolving…" onClick={() => onPick(side)}>
          {found === null ? 'Delete the file' : other === null ? 'Keep the file' : data.kind === 'submodule' ? 'Take this commit' : 'Take this file'}
        </api.BusyButton>
      </header>
      <div className="min-h-0 flex-1">{body}</div>
    </section>
  );
}

export function PickMerger({ region, path, data, onClose }: { region: RegionProps; path: string; data: Loaded; onClose(): void }) {
  const { api } = region;
  const repo = region.page.repo ?? '';
  const [external, setExternal] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus(), []);
  const pick = async (side: 'ours' | 'theirs'): Promise<void> => {
    try {
      if (await keepsEdits(region, [path], data[side] === null ? 'Delete the file' : `Take ${data.names[side]}`)) return;
      if (reportOperation(await api.call('conflictPick', { repo, path, side }))) onClose();
    } catch (error) {
      api.notice(errorText(error));
    }
  };
  const notes = sideNotes(repo);
  const what = data.ours === null || data.theirs === null ? 'One side deleted the file. Keep it or delete it.' : data.kind === 'submodule' ? 'Both sides moved the submodule. Take one commit.' : 'git cannot merge this file. Take one side.';
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col outline-none"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="flex h-9 flex-none items-center gap-2 border-b border-line px-3">
        <span className="text-base font-semibold text-text">Conflict resolver</span>
        <span className="min-w-0 truncate font-mono text-sm text-muted">{path}</span>
        <span className="text-sm text-muted">{what}</span>
        <span className="flex-1" />
        <button type="button" onClick={() => setExternal(true)} className="btn btn-secondary h-7">
          External tool
        </button>
        <button type="button" onClick={onClose} className="btn btn-secondary h-7">
          Close
        </button>
      </div>
      <div className="flex min-h-0 flex-1 gap-3 overflow-auto p-3">
        <SideCard api={api} side="ours" data={data} note={notes.ours} path={path} onPick={pick} />
        <SideCard api={api} side="theirs" data={data} note={notes.theirs} path={path} onPick={pick} />
      </div>
      {external && <ExternalMerge region={region} path={path} onClose={() => setExternal(false)} onEnd={(resolved) => resolved && onClose()} />}
    </div>
  );
}

export const needsPick = (data: Loaded): boolean => data.kind !== 'text' || data.ours === null || data.theirs === null || data.result === null;

export function Merger({ region, path, onClose }: { region: RegionProps; path: string; onClose(): void }) {
  const { api } = region;
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const place = usePagePlace(anchor);
  const [data, setData] = useState<Loaded | { error: string } | null>(null);
  const [round, setRound] = useState(0);
  const repo = region.page.repo;
  useEffect(() => {
    let live = true;
    setData(null);
    if (repo !== null) api.call('conflict', { repo, path }).then((loaded) => live && setData(loaded), (error: unknown) => live && setData({ error: errorText(error) }));
    return () => {
      live = false;
    };
  }, [api, repo, path, round]);
  useEffect(() => {
    if (place !== null && box.current?.contains(document.activeElement) !== true) box.current?.focus();
  }, [place !== null]);
  return (
    <>
      <span ref={anchor} hidden />
      {place !== null && (
        <div ref={box} role="dialog" aria-label="Conflict resolver" data-keeps-esc="" tabIndex={-1} style={place} className="fixed z-40 flex min-h-0 flex-col bg-raised outline-none">
          {data === null ? (
            <div className="p-3">
              <api.Wait text={`Reading the conflict of ${path}…`} />
            </div>
          ) : 'error' in data ? (
            <div className="flex flex-col items-start gap-2 p-3" onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), onClose())}>
              <p className="text-red">{data.error}</p>
              <button type="button" onClick={onClose} className="btn btn-secondary h-7">
                Close
              </button>
            </div>
          ) : needsPick(data) ? (
            <PickMerger region={region} path={path} data={data} onClose={onClose} />
          ) : (
            <TextMerger key={round} region={region} path={path} data={data} onClose={onClose} onReload={() => setRound((value) => value + 1)} />
          )}
        </div>
      )}
    </>
  );
}
