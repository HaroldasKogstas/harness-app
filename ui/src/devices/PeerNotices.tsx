import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons.tsx';

const shownMs = 12_000;

const most = 3;

export function usePeerNotices(): { bars: ReactNode; add(text: string): void } {
  const [notices, setNotices] = useState<ReadonlyArray<{ id: number; text: string }>>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const count = useRef(0);
  const drop = useCallback((id: number) => setNotices((current) => current.filter((item) => item.id !== id)), []);
  useEffect(() => {
    const held = timers.current;
    return () => held.forEach((timer) => clearTimeout(timer));
  }, []);
  const add = useCallback(
    (text: string) => {
      const id = ++count.current;
      setNotices((current) => [...current.filter((item) => item.text !== text), { id, text }].slice(-most));
      timers.current.add(setTimeout(() => drop(id), shownMs));
    },
    [drop],
  );
  return {
    bars: notices.map(({ id, text }) => (
      <p key={id} role="status" data-testid="peer-notice" className="flex items-start gap-3 rounded-[3px] border border-line2 px-4 py-2 text-muted">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
        <button type="button" aria-label="Close the message" title="Close the message" onClick={() => drop(id)} className="flex-none text-muted hover:text-text">
          <Icon name="x" />
        </button>
      </p>
    )),
    add,
  };
}
