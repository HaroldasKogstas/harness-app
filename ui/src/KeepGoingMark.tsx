import { useEffect, useState } from 'react';
import { keepGoingText, type KeepGoingView } from '@harness/protocol/sessions';
import { goingDetail, goingFace } from './goingFace.ts';
import { Icon } from './icons.tsx';
import { play } from './impulse.ts';
import { OptionMark, OptionRow, toggleClass, ToggleSize, useRowLook } from './rowLook.tsx';

export function KeepGoingMark({ view }: { view: KeepGoingView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="keep-going-mark" title={keepGoingText(view)} className={`flex-none ${view.blocked === null && view.limit === null ? 'text-acc2' : 'text-faint'}`}>
      <Icon name="repeat" className="size-3" />
    </span>
  );
}

type GoingProps = { view?: KeepGoingView | undefined; planned?: boolean; minutes: number; onToggle(on: boolean): void };

export function KeepGoingButton(props: GoingProps) {
  const look = useRowLook();
  if (look.kind === 'mark') return (props.planned ?? props.view !== undefined) ? <OptionMark icon="repeat" className={props.view?.blocked == null && props.view?.limit == null ? 'text-acc2' : 'text-acc2 opacity-60'} /> : null;
  if (look.kind === 'size') return <ToggleSize icon="repeat" />;
  return look.kind === 'row' && look.page !== null ? null : <GoingToggle {...props} />;
}

function GoingToggle({ view, planned, minutes, onToggle }: GoingProps) {
  const row = useRowLook().kind === 'row';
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
  const toggle = (): void => {
    setWant(!on);
    onToggle(!on);
  };
  if (row) return <OptionRow icon="repeat" tone={face.tone === 'off' ? undefined : face.tone === 'on' ? 'text-acc2' : 'text-acc2 opacity-60'} label="Keep going" detail={goingDetail(on, view, Date.now(), minutes)} on={on} title={face.hover} testId="keep-going-option" onSelect={toggle} />;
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
        toggle();
      }}
      className={`warm-toggle ${toggleClass} ${on ? 'border-acc' : 'border-line2 text-faint hover:text-muted'}`}
    >
      <Icon name="repeat" className={`size-3.5 flex-none ${face.tone === 'on' ? 'text-acc2' : face.tone === 'blocked' ? 'text-acc2 opacity-60' : ''}`} />
      {face.lead !== '' && <span className="flex-none pl-1.5 font-mono text-xs whitespace-pre tabular-nums text-muted @max-[48rem]/prompt:hidden">{face.lead}</span>}
    </button>
  );
}
