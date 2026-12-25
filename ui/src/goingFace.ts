import { keepGoingText, type KeepGoingView } from '@harness/protocol/sessions';
import { countdown, nextChange } from './warmFace.ts';

export type GoingFace = { lead: string; tone: 'off' | 'on' | 'blocked'; hover: string; wait: number | null };

const idle = (minutes: number): string => `${minutes} idle ${minutes === 1 ? 'minute' : 'minutes'}`;

export function goingFace(on: boolean, view: KeepGoingView | undefined, now: number, minutes: number, planned = false): GoingFace {
  if (!on) return { lead: '', tone: 'off', hover: `Keep going: the Harness sends a Prompt after ${idle(minutes)}. Click to turn it on.`, wait: null };
  if (view === undefined) return { lead: '', tone: 'on', hover: `Keep going ${planned ? 'starts with this Session' : 'is on'}: the Harness sends a Prompt after ${idle(minutes)}.`, wait: null };
  const hover = keepGoingText(view);
  if (view.blocked !== null) return { lead: '', tone: 'blocked', hover, wait: null };
  if (view.next === null) return { lead: '', tone: 'on', hover, wait: null };
  const left = view.next - now;
  return { lead: `in ${countdown(left)}`, tone: view.limit === null ? 'on' : 'blocked', hover, wait: nextChange(left) };
}

export function goingDetail(on: boolean, view: KeepGoingView | undefined, now: number, minutes: number): string {
  if (!on || view === undefined) return `A Prompt after ${idle(minutes)}`;
  if (view.blocked !== null) return `Waits: ${view.blocked}`;
  if (view.next === null) return 'On. The Session works now';
  return view.limit === null ? `The next Prompt in ${countdown(view.next - now)}` : `Waits for the reset of the ${view.limit}`;
}
