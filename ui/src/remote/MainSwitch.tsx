import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePhone } from '../compact/mode.ts';
import { useFrameClear } from './framePlace.tsx';

const heldMs = 400;

export function MainSwitch({ frame, standIn, children }: { frame: string | null; standIn?: (() => ReactNode) | undefined; children: ReactNode }) {
  const id = frame ?? 'own';
  const phone = usePhone();
  const waits = !useFrameClear(frame) && !phone;
  const last = useRef<{ id: string; view: ReactNode } | null>(null);
  const [late, setLate] = useState<string | null>(null);
  const before = last.current;
  const holds = waits && late !== id && before !== null && before.id !== id;
  const stands = waits && !holds && standIn !== undefined;
  useEffect(() => {
    if (!holds) last.current = { id, view: children };
  });
  useEffect(() => {
    if (!holds) return setLate(null);
    const timer = setTimeout(() => setLate(id), heldMs);
    return () => clearTimeout(timer);
  }, [holds, id]);
  return (
    <>
      {holds && (
        <div key={before.id} inert aria-hidden="true" data-testid="held-view" className="absolute inset-0 flex">
          {before.view}
        </div>
      )}
      {stands && <div className="stand-in absolute inset-0 flex">{standIn()}</div>}
      <div key={id} className={`relative flex min-h-0 min-w-0 flex-1 ${holds ? 'opacity-0' : ''} ${stands ? 'pointer-events-none' : ''}`}>
        {children}
      </div>
    </>
  );
}
