import type { ChatWarmSwitch } from '@harness/protocol/chat';
import type { WarmCause } from '@harness/protocol/keep-warm';
import { Icon } from '../icons.tsx';
import { clock, stamp, weekday } from '@harness/protocol/when';

const causes: Record<WarmCause, string> = {
  you: 'by you',
  agent: 'by an agent',
  all: 'by you, for all Sessions',
  ended: 'the time ended',
  cold: 'two pings found the cache cold',
};

const endOf = (at: number, from: number): string => (at - from > 20 * 60 * 60_000 ? `${weekday(at)} ${clock(at)}` : clock(at));

function warmSwitchText(row: ChatWarmSwitch): string {
  const by = row.cause === null ? [] : [causes[row.cause]];
  if (!row.on) return ['Keep warm off', stamp(row.at), ...by].join(' · ');
  return [
    'Keep warm on',
    stamp(row.at),
    ...(row.until === null ? [] : [`until ${endOf(row.until, row.at)}`]),
    ...(row.minutes === null ? [] : [`a ping each ${row.minutes} min`]),
    ...(row.cause === 'agent' ? by : []),
  ].join(' · ');
}

export function WarmSwitch({ row }: { row: ChatWarmSwitch }) {
  return (
    <div data-testid="warm-switch-row" className={`flex items-center gap-1.5 font-mono text-[11.5px] ${row.on ? 'text-muted' : 'text-faint'}`}>
      <Icon name="flame" className={`size-[11px] ${row.on ? 'text-acc' : 'text-faint'}`} />
      <span>{warmSwitchText(row)}</span>
    </div>
  );
}
