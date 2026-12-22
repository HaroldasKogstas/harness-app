import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FitRowProps, FitTextProps } from '@harness/extension-api';

const rowGap = 8;
const labelLeastPx = 26;

export const formTemplate = (form: string): string => form.replace(/\d/g, '0');

export function fitForm(widths: readonly number[], room: number, alone = room): number {
  const beside = widths.findIndex((width) => width <= room);
  const index = beside < 0 ? widths.findIndex((width) => width <= alone) : beside;
  return index < 0 ? Math.max(0, widths.length - 1) : index;
}

function useFit(forms: readonly string[], host: RefObject<HTMLElement | null>, text: RefObject<HTMLElement | null>, font: string, beside = 0): { form: string; width: number; room: number } {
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
      const widths = templates.map((template) => Math.ceil(context.measureText(upper ? template.toUpperCase() : template).width));
      const room = box.clientWidth === 0 ? Infinity : box.clientWidth;
      setFit((old) => (old.room === room && old.widths.join() === widths.join() ? old : { room, widths }));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(box);
    return () => observer?.disconnect();
  }, [key, font, host, text]);
  const index = fitForm(fit.widths, fit.room - beside, fit.room);
  return { form: forms[index] ?? forms[0] ?? '', width: fit.widths[index] ?? 0, room: fit.room };
}

export function FitRow({ label, forms, labelClassName = 'type-status-label min-w-0 flex-1 truncate', valueClassName = '', labelLeast = labelLeastPx, start = false }: FitRowProps) {
  const row = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLSpanElement>(null);
  const { form, width, room } = useFit(forms, row, value, valueClassName, labelLeast + rowGap);
  return (
    <span ref={row} className={`flex min-w-0 items-baseline gap-2 ${start ? 'justify-start' : 'justify-end'}`}>
      {room - width - rowGap >= labelLeast && <span className={labelClassName}>{label}</span>}
      <span ref={value} className={`${width <= room ? 'flex-none' : 'min-w-0'} overflow-hidden ${start ? 'text-left' : 'text-right'} whitespace-pre ${valueClassName}`} style={width > 0 ? { width } : undefined}>
        {form.trim()}
      </span>
    </span>
  );
}

export function FitText({ forms, className = '' }: FitTextProps) {
  const text = useRef<HTMLSpanElement>(null);
  const { form } = useFit(forms, text, text, className);
  return (
    <span ref={text} className={`block min-w-0 truncate whitespace-pre ${className}`}>
      {form.trim()}
    </span>
  );
}
