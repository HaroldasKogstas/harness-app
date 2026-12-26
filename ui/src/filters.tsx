import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { FilterMenuProps, ProjectFilterProps } from '@harness/extension-api';
import { dateRanges, type DateRange } from '@harness/protocol/search';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { useDismiss } from './SessionMenu.tsx';
import { useOpenToRoom } from './float.ts';
import { Checkbox, DateField, FindField, Marked, Select, useFitRight } from './controls.tsx';
import { DeviceBadge, useProjectPcs } from './devices/DeviceMark.tsx';
import { findOptions } from './optionSearch.ts';
import { usePopup } from './popups.ts';
import { usePhone } from './compact/mode.ts';
import { Sheet, SheetRow } from './compact/Sheet.tsx';
import { Icon } from './icons.tsx';

const rangeNames: Record<DateRange['range'], string> = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', year: 'This year', all: 'All time', custom: 'Custom' };

const dayValue = (time: number | null): string => (time === null ? '' : new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 10));

function dayOf(value: string, end: boolean): number | null {
  if (value === '') return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + (end ? 1 : 0)).getTime();
}

export function DateFilter({ value, onChange }: { value: DateRange; onChange(value: DateRange): void }) {
  const phone = usePhone();
  const range = <Select label="Date range" value={value.range} options={dateRanges.map((range) => ({ value: range, label: rangeNames[range] }))} onChange={(range) => onChange({ ...value, range })} />;
  const from = <DateField label="From" value={dayValue(value.from)} onChange={(day) => onChange({ ...value, from: dayOf(day, false) })} />;
  const to = <DateField label="To" value={value.to === null ? '' : dayValue(value.to - 1)} onChange={(day) => onChange({ ...value, to: dayOf(day, true) })} />;
  if (phone) {
    return (
      <>
        {range}
        {value.range === 'custom' && (
          <span className="sheet-days">
            From {from} to {to}
          </span>
        )}
      </>
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      {range}
      {value.range === 'custom' && (
        <>
          {from}
          {to}
        </>
      )}
    </span>
  );
}

function useProjectPick({ projects, off, none, onChange }: ProjectFilterProps) {
  const [text, setText] = useState('');
  const sorted = [...projects].sort((a, b) => compareTextLoose(a.name, b.name));
  const found = findOptions(sorted.map((project) => ({ label: project.name, title: project.path })), text);
  const paths = new Set(found.map((item) => sorted[item.index]?.path));
  const pcsOf = useProjectPcs();
  const manyPcs = new Set(projects.flatMap((project) => pcsOf(project.path).map((pc) => pc.deviceId))).size > 1;
  const on = (path: string): boolean => !none && !off.includes(path);
  const narrows = text.trim() !== '';
  return {
    text,
    setText,
    rows: found.map(({ index, label }) => ({ project: sorted[index] as (typeof sorted)[number], spans: label })),
    on,
    badges: (path: string): ReactNode[] => (manyPcs && path !== '' ? pcsOf(path).map((pc) => <DeviceBadge key={pc.deviceId} device={pc.deviceId} />) : []),
    names: narrows ? (['Select these', 'Unselect these'] as const) : (['Select all', 'Select none'] as const),
    choose(all: boolean): void {
      if (!narrows) return onChange([], !all);
      onChange(sorted.map((project) => project.path).filter((path) => (paths.has(path) ? !all : !on(path))), false);
    },
    toggle(path: string): void {
      if (none) onChange(projects.map((project) => project.path).filter((item) => item !== path), false);
      else onChange(on(path) ? [...off, path] : off.filter((item) => item !== path), false);
    },
    only: (path: string): void => onChange(projects.map((project) => project.path).filter((item) => item !== path), false),
    onlyFound(): boolean {
      if (!narrows || found.length === 0) return false;
      onChange(sorted.map((project) => project.path).filter((path) => !paths.has(path)), false);
      return true;
    },
  };
}

function ProjectList({ opener, onClose, ...props }: ProjectFilterProps & { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  const { text, setText, rows, on, badges, names, choose, toggle, only, onlyFound } = useProjectPick(props);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  usePopup(text === '' ? null : () => setText(''), () => [box.current]);
  useOpenToRoom(box, 'down');
  useFitRight(box);
  useLayoutEffect(() => {
    if (list.current !== null) list.current.style.height = `${list.current.offsetHeight}px`;
  }, []);
  const move = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    if (event.key === 'Enter' && event.target === field.current && onlyFound()) {
      event.preventDefault();
      onClose();
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    const boxes = [...(list.current?.querySelectorAll('input') ?? [])];
    const at = boxes.findIndex((box) => box === document.activeElement);
    if (event.key === 'ArrowDown') boxes[at + 1]?.focus();
    else (boxes[at - 1] ?? field.current)?.focus();
  };
  return (
    <div ref={ref} role="dialog" aria-label="Projects" data-own-keys onKeyDown={move} className="absolute top-full left-0 z-50 mt-1 flex w-[280px] flex-col gap-1 rounded-[3px] border border-line2 bg-raised p-2 text-base shadow-[var(--shadow-float)]">
      <div className="option-search option-search-in">
        <FindField label="Find a Project" hint="Find a Project" text={text} onText={setText} field={field} />
      </div>
      <div className="flex flex-none gap-1.5">
        <button type="button" disabled={rows.length === 0} className="btn btn-secondary h-7 flex-1 px-2" onClick={() => choose(true)}>
          {names[0]}
        </button>
        <button type="button" disabled={rows.length === 0} className="btn btn-secondary h-7 flex-1 px-2" onClick={() => choose(false)}>
          {names[1]}
        </button>
      </div>
      <div ref={list} className="flex max-h-[50vh] min-h-0 flex-col overflow-y-auto">
        {rows.length === 0 && <span className="px-1 text-faint">No match</span>}
        {rows.map(({ project, spans }) => (
          <Checkbox key={project.path} title={project.path} checked={on(project.path)} onChange={() => toggle(project.path)} className="group flex h-7 flex-none rounded-[3px] px-1 hover:bg-hover">
            <span className="min-w-0 flex-1 truncate">
              <Marked text={project.name} spans={spans} />
            </span>
            <button type="button" title={`Show only ${project.name}`} onClick={() => only(project.path)} className="hidden flex-none text-sm text-acc2 group-hover:block group-has-[:focus-visible]:block hover:underline">
              only
            </button>
            {badges(project.path)}
            <span className="font-mono text-xs text-faint group-hover:hidden group-has-[:focus-visible]:hidden">{project.sessions}</span>
          </Checkbox>
        ))}
      </div>
    </div>
  );
}

function ProjectSheet({ onClose, ...props }: ProjectFilterProps & { onClose(): void }) {
  const { text, setText, rows, on, badges, names, choose, toggle } = useProjectPick(props);
  return (
    <Sheet
      label="Projects"
      title="Projects"
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={rows.length === 0} className="btn btn-secondary" onClick={() => choose(false)}>
            {names[1]}
          </button>
          <button type="button" disabled={rows.length === 0} className="btn btn-secondary" onClick={() => choose(true)}>
            {names[0]}
          </button>
        </>
      }
    >
      <div className="sheet-search">
        <label className="sheet-find">
          <FindField label="Find a Project" hint="Find a Project" text={text} onText={setText} />
        </label>
      </div>
      {rows.length === 0 && <p className="sheet-empty">No match</p>}
      {rows.map(({ project, spans }) => (
        <SheetRow key={project.path} label={<Marked text={project.name} spans={spans} />} value={<span className="flex items-center gap-1.5">{badges(project.path)}{project.sessions}</span>} checked={on(project.path)} stay onSelect={() => toggle(project.path)} />
      ))}
    </Sheet>
  );
}

export function ProjectFilter(props: ProjectFilterProps) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const picked = props.none ? [] : props.projects.filter((project) => !props.off.includes(project.path));
  const label = !props.none && picked.length === props.projects.length ? 'All Projects' : picked.length === 1 ? (picked[0]?.name ?? '') : `${picked.length} of ${props.projects.length} Projects`;
  return (
    <span className="select-box">
      <button ref={opener} type="button" aria-expanded={open} aria-haspopup="dialog" title={picked.length === 1 ? picked[0]?.path : undefined} onClick={() => setOpen((value) => !value)} className="select">
        <span className="max-w-[160px] min-w-0 truncate">{label}</span>
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && (phone ? <ProjectSheet {...props} onClose={close} /> : <ProjectList {...props} opener={opener} onClose={close} />)}
    </span>
  );
}

function FilterList({ groups, count, onReset, opener, onClose }: FilterMenuProps & { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useOpenToRoom(box, 'down');
  useFitRight(box);
  return (
    <div ref={ref} role="dialog" aria-label="Filters" className="absolute top-full left-0 z-50 mt-1 flex w-max max-w-[300px] min-w-[200px] flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 text-base whitespace-nowrap shadow-[var(--shadow-float)]">
      {groups.map((group, index) => (
        <div key={group.name ?? index} role="group" aria-label={group.name} className={`flex flex-none flex-col ${index === 0 ? '' : 'mt-1 border-t border-line pt-1'}`}>
          {group.name !== undefined && <span className="px-2 pt-1 pb-0.5 text-sm text-faint">{group.name}</span>}
          {group.items.map((item) => (
            <Checkbox key={item.id} checked={item.on} onChange={item.set} {...(item.hint === undefined ? {} : { title: item.hint })} className="flex h-7 rounded-[3px] px-2 hover:bg-hover">
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </Checkbox>
          ))}
        </div>
      ))}
      {onReset !== undefined && count > 0 && (
        <button type="button" onClick={onReset} className="btn btn-plain mt-1 h-7 flex-none justify-start rounded-none border-0 border-t border-line px-2">
          Reset the filters
        </button>
      )}
    </div>
  );
}

function FilterSheet({ groups, count, onReset, onClose, children }: FilterMenuProps & { onClose(): void }) {
  return (
    <Sheet
      label="Filters"
      title="Filters"
      onClose={onClose}
      footer={
        onReset === undefined ? undefined : (
          <button type="button" disabled={count === 0} className="btn btn-secondary" onClick={onReset}>
            Reset the filters
          </button>
        )
      }
    >
      {children}
      {groups.map((group, index) => (
        <div key={group.name ?? index} role="group" aria-label={group.name} className="sheet-part">
          {group.name !== undefined && <span className="sheet-heading">{group.name}</span>}
          {group.items.map((item) => (
            <SheetRow key={item.id} label={item.label} detail={item.hint} checked={item.on} toggle onSelect={() => item.set(!item.on)} />
          ))}
        </div>
      ))}
    </Sheet>
  );
}

export function FilterMenu({ className = '', ...props }: FilterMenuProps) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <span className={`select-box ${className}`}>
      <button ref={opener} type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={props.count === 0 ? 'Filters' : `Filters, ${props.count} on`} onClick={() => setOpen((value) => !value)} className="select">
        <Icon name="sliders" className="size-3.5 flex-none text-faint" />
        <span className="filter-word">Filters</span>
        {props.count > 0 && <span className="filter-count">{props.count}</span>}
      </button>
      {open && (phone ? <FilterSheet {...props} onClose={close} /> : <FilterList {...props} opener={opener} onClose={close} />)}
    </span>
  );
}
