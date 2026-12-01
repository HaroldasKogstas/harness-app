import { useCallback, useRef, useState, type RefObject } from 'react';
import type { ProjectFilterProps } from '@harness/extension-api';
import { dateRanges, type DateRange } from '@harness/protocol/search';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { useDismiss } from './SessionMenu.tsx';
import { useInside } from './float.ts';
import { Checkbox, DateField, Select } from './controls.tsx';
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
  useInside(box);
  const on = (path: string): boolean => !none && !off.includes(path);
  const toggle = (path: string): void => {
    if (none) onChange(projects.map((project) => project.path).filter((item) => item !== path), false);
    else onChange(on(path) ? [...off, path] : off.filter((item) => item !== path), false);
  };
  return (
    <div ref={ref} role="dialog" aria-label="Projects" className="absolute top-full left-0 z-50 mt-1 flex max-h-[60vh] w-[280px] flex-col gap-1 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-2 text-[12.5px] shadow-[var(--shadow-float)]">
      <div className="flex gap-1.5">
        <button type="button" className="btn btn-secondary" onClick={() => onChange([], false)}>
          Select all
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => onChange([], true)}>
          Select none
        </button>
      </div>
      {[...projects]
        .sort((a, b) => compareTextLoose(a.name, b.name))
        .map((project) => (
          <Checkbox key={project.path} title={project.path} checked={on(project.path)} onChange={() => toggle(project.path)} className="flex">
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            <span className="font-mono text-[11px] text-faint">{project.sessions}</span>
          </Checkbox>
        ))}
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
