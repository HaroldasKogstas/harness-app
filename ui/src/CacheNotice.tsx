import { useEffect, useState } from 'react';
import { cacheMs, cacheNoticeMs, keepWarmText, type KeepWarmView } from '@harness/protocol/keep-warm';
import { tokens } from './PromptRow.tsx';

const urgentMs = 2 * 60_000;

const clockOf = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const box = 'rounded-[3px] border border-line2 bg-raised px-3 py-1.5 text-[12.5px] text-muted';

export function CacheNotice({ cacheAt, size, warm, onKeepWarm }: { cacheAt: number; size: number; warm: KeepWarmView | undefined; onKeepWarm(): void }) {
  const [now, setNow] = useState(Date.now);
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
  if (age < cacheNoticeMs) return null;
  const context = tokens(size);
  if (age >= cacheMs) {
    return (
      <p data-testid="resume-warning" className={box}>
        The cache of this Session has ended. The next Prompt reads its {context} tokens of context with no cache.
      </p>
    );
  }
  if (warm !== undefined && warm.blocked === null && warm.next !== null && warm.next < cacheAt + cacheMs) {
    return (
      <p data-testid="cache-warm" className={box}>
        {keepWarmText(warm, now)}
      </p>
    );
  }
  const left = cacheAt + cacheMs - now;
  return (
    <div data-testid="cache-countdown" role="status" className={`flex items-center gap-3 ${box}`}>
      <p className="min-w-0 flex-1">
        The cache of this Session ends in{' '}
        <b data-testid="cache-left" className={`font-mono font-semibold tabular-nums ${left <= urgentMs ? 'text-red' : 'text-text'}`}>
          {clockOf(left)}
        </b>
        . After that, the next Prompt reads its {context} tokens of context with no cache.{warm?.blocked == null ? '' : ` Keep warm sends no ping: ${warm.blocked}.`}
      </p>
      {warm === undefined && (
        <button type="button" className="btn btn-secondary h-7 flex-none" onClick={onKeepWarm}>
          Keep warm
        </button>
      )}
    </div>
  );
}
