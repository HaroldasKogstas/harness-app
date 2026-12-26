import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FitPcsProps, FitRowProps, FitTextProps } from '@harness/extension-api';
import { DeviceBadge } from './devices/DeviceMark.tsx';

const rowGap = 8;
const pcIconPx = 16;
const labelLeastPx = 26;

export const formTemplate = (form: string): string => form.replace(/\d/g, '0');

export function fitForm(widths: readonly number[], room: number, alone = room): number {
  const beside = widths.findIndex((width) => width <= room);
  const index = beside < 0 ? widths.findIndex((width) => width <= alone) : beside;
  return index < 0 ? Math.max(0, widths.length - 1) : index;
}

function useFit(forms: readonly string[], host: RefObject<HTMLElement | null>, text: RefObject<HTMLElement | null>, font: string, beside = 0, icons = 0): { index: number; width: number; room: number } {
  const [fit, setFit] = useState<{ room: number; widths: number[] }>({ room: Infinity, widths: [] });
  const key = forms.map(formTemplate).join('\n');
  useLayoutEffect(() => {
    const box = host.current;
    const value = text.current;
    if (box === null || value === null) return;
    const context = document.createElement('canvas').getContext('2d');
    const templates = key.split('\n');
    const measure = (): void => {
      if (context === null) return;
      const style = getComputedStyle(value);
      context.font = style.font;
      context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
      const upper = style.textTransform === 'uppercase';
      const widths = templates.map((template) => Math.ceil(context.measureText(upper ? template.toUpperCase() : template).width) + icons);
      const room = box.clientWidth === 0 ? Infinity : box.clientWidth;
      setFit((old) => (old.room === room && old.widths.join() === widths.join() ? old : { room, widths }));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(box);
    return () => observer?.disconnect();
  }, [key, font, host, text, icons]);
  const index = fitForm(fit.widths, fit.room - beside, fit.room);
  return { index, width: fit.widths[index] ?? 0, room: fit.room };
}

const formAt = (forms: readonly string[], index: number): string => forms[Math.min(index, forms.length - 1)] ?? '';

export function FitRow({ label, forms, labelClassName = 'type-status-label min-w-0 flex-1 truncate', valueClassName = '', labelLeast = labelLeastPx, start = false }: FitRowProps) {
  const row = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLSpanElement>(null);
  const { index, width, room } = useFit(forms, row, value, valueClassName, labelLeast + rowGap);
  return (
    <span ref={row} className={`flex min-w-0 items-baseline gap-2 ${start ? 'justify-start' : 'justify-end'}`}>
      {room - width - rowGap >= labelLeast && <span className={labelClassName}>{label}</span>}
      <span ref={value} className={`${width <= room ? 'flex-none' : 'min-w-0'} overflow-hidden ${start ? 'text-left' : 'text-right'} whitespace-pre ${valueClassName}`} style={width > 0 ? { width } : undefined}>
        {formAt(forms, index).trim()}
      </span>
    </span>
  );
}

export function FitPcs({ label, items, labelClassName = 'type-status-label min-w-0 flex-1 truncate', valueClassName = '', labelLeast = labelLeastPx }: FitPcsProps) {
  const row = useRef<HTMLSpanElement>(null);
  const values = useRef<HTMLSpanElement>(null);
  const levels = Array.from({ length: Math.max(...items.map(({ forms }) => forms.length)) }, (_, level) => items.map(({ forms }) => formAt(forms, level)).join(''));
  const { index, width, room } = useFit(levels, row, values, valueClassName, label === undefined ? 0 : labelLeast + rowGap, items.length * pcIconPx + (items.length - 1) * rowGap);
  const named = label !== undefined && room - width - rowGap >= labelLeast;
  return (
    <span ref={row} className="flex min-w-0 items-center gap-2">
      {named && <span className={labelClassName}>{label}</span>}
      <span ref={values} className={`flex h-lh min-w-0 flex-wrap gap-x-2 overflow-hidden tracking-normal whitespace-pre ${named ? 'justify-end' : ''} ${valueClassName}`}>
        {items.map(({ pc, forms, color }) => {
          const form = formAt(forms, index);
          return (
            <span key={pc.deviceId} data-pc={pc.deviceId} className="flex flex-none items-center gap-1">
              <DeviceBadge device={pc.deviceId} color={pc.color} off={!pc.online} />
              <span className={named && items.length === 1 ? 'text-right' : 'text-left'} style={{ minWidth: `${form.length}ch`, color }}>
                {form.trim()}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

export function FitText({ forms, className = '' }: FitTextProps) {
  const text = useRef<HTMLSpanElement>(null);
  const { index } = useFit(forms, text, text, className);
  return (
    <span ref={text} className={`block min-w-0 truncate whitespace-pre ${className}`}>
      {formAt(forms, index).trim()}
    </span>
  );
}
