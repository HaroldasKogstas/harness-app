import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ProjectFilterProps } from '@harness/extension-api';
import { dateRanges, type DateRange } from '@harness/protocol/search';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { useDismiss } from './SessionMenu.tsx';
import { useOpenToRoom } from './float.ts';
import { Checkbox, DateField, FindField, Marked, searchFrom, Select, useFitRight } from './controls.tsx';
import { findOptions } from './optionSearch.ts';
import { usePopup } from './popups.ts';
import { Icon } from './icons.tsx';

const rangeNames: Record<DateRange['range'], string> = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', year: 'This year', all: 'All time', custom: 'Custom' };

const dayValue = (time: number | null): string => (time === null ? '' : new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 10));

function dayOf(value: string, end: boolean): number | null {
  if (value === '') return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + (end ? 1 : 0)).getTime();
}

export function DateFilter({ value, onChange }: { value: DateRange; onChange(value: DateRange): void }) {
  return (
    <span className="flex items-center gap-1.5">
      <Select label="Date range" value={value.range} options={dateRanges.map((range) => ({ value: range, label: rangeNames[range] }))} onChange={(range) => onChange({ ...value, range })} />
      {value.range === 'custom' && (
        <>
          <DateField label="From" value={dayValue(value.from)} onChange={(day) => onChange({ ...value, from: dayOf(day, false) })} />
          <DateField label="To" value={value.to === null ? '' : dayValue(value.to - 1)} onChange={(day) => onChange({ ...value, to: dayOf(day, true) })} />
        </>
      )}
    </span>
  );
}

function ProjectList({ projects, off, none, onChange, opener, onClose }: ProjectFilterProps & { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const searches = projects.length >= searchFrom;
  usePopup(text === '' ? null : () => setText(''), () => [box.current]);
  useOpenToRoom(box, 'down');
  useFitRight(box);
  useLayoutEffect(() => {
    if (searches && list.current !== null) list.current.style.height = `${list.current.offsetHeight}px`;
  }, []);
  const sorted = [...projects].sort((a, b) => compareTextLoose(a.name, b.name));
  const found = findOptions(sorted.map((project) => ({ label: project.name, title: project.path })), text);
  const paths = new Set(found.map((item) => sorted[item.index]?.path));
  const choose = (all: boolean): void => {
    if (text.trim() === '') return onChange([], !all);
    onChange(sorted.map((project) => project.path).filter((path) => (paths.has(path) ? !all : !on(path))), false);
  };
  const on = (path: string): boolean => !none && !off.includes(path);
  const toggle = (path: string): void => {
    if (none) onChange(projects.map((project) => project.path).filter((item) => item !== path), false);
    else onChange(on(path) ? [...off, path] : off.filter((item) => item !== path), false);
  };
  return (
    <div ref={ref} role="dialog" aria-label="Projects" className="absolute top-full left-0 z-50 mt-1 flex w-[280px] flex-col gap-1 rounded-[3px] border border-line2 bg-raised p-2 text-[12.5px] shadow-[var(--shadow-float)]">
      {searches && (
        <div className="option-search option-search-in">
          <FindField label="Find a Project" text={text} onText={setText} />
        </div>
      )}
      <div className="flex flex-none gap-1.5">
        <button type="button" className="btn btn-secondary" onClick={() => choose(true)}>
          {text.trim() === '' ? 'Select all' : 'Select these'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => choose(false)}>
          {text.trim() === '' ? 'Select none' : 'Unselect these'}
        </button>
      </div>
      <div ref={list} className="flex max-h-[50vh] min-h-0 flex-col gap-1 overflow-y-auto">
        {found.length === 0 && <span className="px-1 text-faint">No match</span>}
        {found.map(({ index, label }) => {
          const project = sorted[index] as (typeof sorted)[number];
          return (
            <Checkbox key={project.path} title={project.path} checked={on(project.path)} onChange={() => toggle(project.path)} className="flex flex-none">
              <span className="min-w-0 flex-1 truncate">
                <Marked text={project.name} spans={label} />
              </span>
              <span className="font-mono text-[11px] text-faint">{project.sessions}</span>
            </Checkbox>
          );
        })}
      </div>
    </div>
  );
}

export function ProjectFilter(props: ProjectFilterProps) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const shown = props.none ? 0 : props.projects.filter((project) => !props.off.includes(project.path)).length;
  const label = !props.none && shown === props.projects.length ? 'All Projects' : `${shown} of ${props.projects.length} Projects`;
  return (
    <span className="select-box">
      <button ref={opener} type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="select">
        {label}
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && <ProjectList {...props} opener={opener} onClose={close} />}
    </span>
  );
}
