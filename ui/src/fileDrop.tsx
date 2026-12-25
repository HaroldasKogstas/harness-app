import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';

const goneMs = 400;

export function useFileDrop(ready: () => boolean, take: (files: File[]) => void): { hint: ReactNode; area: Record<'onDragOver' | 'onDragLeave' | 'onDrop', (event: DragEvent) => void> } {
  const [over, setOver] = useState(false);
  const gone = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(gone.current), []);
  const end = (): void => {
    clearTimeout(gone.current);
    setOver(false);
  };
  const holds = (event: DragEvent): boolean => ready() && event.dataTransfer.types.includes('Files');
  return {
    hint: over && (
      <div data-testid="drop-hint" className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[3px] border-2 border-dashed border-acc bg-glass text-base text-acc2">
        Drop the files to add them to the Draft
      </div>
    ),
    area: {
      onDragOver: (event) => {
        if (!holds(event)) return;
        event.preventDefault();
        setOver(true);
        clearTimeout(gone.current);
        gone.current = setTimeout(end, goneMs);
      },
      onDragLeave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) end();
      },
      onDrop: (event) => {
        end();
        if (event.defaultPrevented || !holds(event) || event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        take([...event.dataTransfer.files]);
      },
    },
  };
}
