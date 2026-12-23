import { useEffect, useState } from 'react';
import { keepGoingText, type KeepGoingView } from '@harness/protocol/sessions';
import { goingFace } from './goingFace.ts';
import { Icon } from './icons.tsx';
import { play } from './impulse.ts';

export function KeepGoingMark({ view }: { view: KeepGoingView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="keep-going-mark" title={keepGoingText(view)} className={`flex-none ${view.blocked === null && view.limit === null ? 'text-acc2' : 'text-faint'}`}>
      <Icon name="repeat" className="size-3" />
    </span>
  );
}

export function KeepGoingButton({ view, planned, minutes, onToggle }: { view?: KeepGoingView | undefined; planned?: boolean; minutes: number; onToggle(on: boolean): void }) {
  const [want, setWant] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);
  const held = planned ?? view !== undefined;
  const on = want ?? held;
  const face = goingFace(on, view, Date.now(), minutes, planned !== undefined);
  useEffect(() => setWant(null), [held]);
  useEffect(() => {
    if (want === null) return;
    const timer = setTimeout(() => setWant(null), 2000);
    return () => clearTimeout(timer);
  }, [want]);
  useEffect(() => {
    if (face.wait === null) return;
    const timer = setTimeout(() => setTick((count) => count + 1), face.wait + 10);
    return () => clearTimeout(timer);
  }, [tick, face.lead, face.wait === null]);
  return (
    <button
      type="button"
      aria-label="Keep going"
      aria-pressed={on}
      data-testid="keep-going-toggle"
      data-on={on || undefined}
      title={face.hover}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        play(event.currentTarget);
        setWant(!on);
        onToggle(!on);
      }}
      className={`warm-toggle hover-lift flex h-6 flex-none items-center rounded-[2px] border px-1.5 @max-[28rem]/prompt:hidden ${on ? 'border-acc' : 'border-line2 text-faint hover:text-muted'}`}
    >
      <Icon name="repeat" className={`size-3.5 flex-none ${face.tone === 'on' ? 'text-acc2' : face.tone === 'blocked' ? 'text-acc2 opacity-60' : ''}`} />
      {face.lead !== '' && <span className="flex-none pl-1.5 font-mono text-[11px] whitespace-pre tabular-nums text-muted @max-[48rem]/prompt:hidden">{face.lead}</span>}
    </button>
  );
}
