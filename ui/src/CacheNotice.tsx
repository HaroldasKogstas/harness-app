import { useEffect, useState } from 'react';
import { cacheMs, cacheNoticeMs, keepWarmText, type KeepWarmView } from '@harness/protocol/keep-warm';
import { useHandheld } from './compact/mode.ts';
import { Icon } from './icons.tsx';
import { tokens } from './PromptRow.tsx';
import { cacheClock, urgentMs } from './warmFace.ts';

const line = 'flex h-6 min-w-0 items-center gap-1.5 text-sm text-muted';

export function CacheNotice({ cacheAt, size, warm, onKeepWarm }: { cacheAt: number; size: number | null; warm: KeepWarmView | undefined; onKeepWarm?: (() => void) | undefined }) {
  const [now, setNow] = useState(Date.now);
  const handheld = useHandheld();
  const age = now - cacheAt;
  useEffect(() => {
    const at = Date.now();
    const passed = at - cacheAt;
    const wait = passed < cacheNoticeMs ? cacheNoticeMs - passed : passed < cacheMs ? 1000 - (passed % 1000) : null;
    if (wait === null) {
      if (now !== at && age < cacheMs) setNow(at);
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), wait + 10);
    return () => clearTimeout(timer);
  }, [cacheAt, now]);
  if (age < cacheNoticeMs || (size === null && age < cacheMs)) return null;
  const reads = size === null ? 'the whole context' : `${tokens(size)} tokens`;
  const icon = <Icon name="flame" className="size-3.5 flex-none text-faint" />;
  if (age >= cacheMs) {
    return (
      <p data-testid="resume-warning" title={`The cache of this Session has ended. The next Prompt reads ${size === null ? reads : `its ${reads} of context`} with no cache.`} className={line}>
        {icon}
        <span className="min-w-0 truncate">{`Cache ended · the next Prompt reads ${reads}`}</span>
      </p>
    );
  }
  if (warm !== undefined && warm.blocked === null && warm.next !== null && warm.next < cacheAt + cacheMs) {
    return (
      <p data-testid="cache-warm" className={line}>
        {icon}
        <span className="min-w-0 truncate">{keepWarmText(warm, now)}</span>
      </p>
    );
  }
  const left = cacheAt + cacheMs - now;
  const blocked = warm?.blocked ?? null;
  return (
    <div data-testid="cache-countdown" role="status" title={`After that, the next Prompt reads its ${reads} of context with no cache.${blocked === null ? '' : ` Keep warm sends no ping: ${blocked}.`}`} className={line}>
      {icon}
      <p className="min-w-0 flex-1 truncate">
        Cache ends in{' '}
        <b data-testid="cache-left" className={`font-mono font-semibold tabular-nums ${left <= urgentMs ? 'text-red' : 'text-text'}`}>
          {cacheClock(left)}
        </b>
        {blocked === null ? (handheld ? ` · then ${reads} to read` : ` · then a Prompt reads ${reads}`) : ` · Keep warm sends no ping: ${blocked}`}
      </p>
      {warm === undefined && onKeepWarm !== undefined && (
        <button type="button" className="btn btn-secondary h-6 flex-none px-2 text-sm" onClick={onKeepWarm}>
          Keep warm
        </button>
      )}
    </div>
  );
}
