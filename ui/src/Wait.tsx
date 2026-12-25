import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BusyButtonProps, WaitProps } from '@harness/extension-api';
import { Spinner } from './Spinner.tsx';

export const waitDelayMs = 300;

const busyDelayMs = 150;

export function Wait({ text, delay = waitDelayMs, className = '' }: WaitProps) {
  const [shown, setShown] = useState(delay <= 0);
  useEffect(() => {
    if (delay <= 0) return;
    const timer = setTimeout(() => setShown(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return (
    <div role="status" data-testid="wait" className={`flex min-h-5 min-w-0 items-center gap-2 text-muted ${shown ? '' : 'invisible'} ${className}`}>
      {shown && (
        <>
          <Spinner />
          <span className="min-w-0 truncate">{text}</span>
        </>
      )}
    </div>
  );
}

export function useLate(waitsFor: string | null, delay = waitDelayMs): boolean {
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (waitsFor === null) return;
    const timer = setTimeout(() => setLate(waitsFor), delay);
    return () => clearTimeout(timer);
  }, [waitsFor, delay]);
  return waitsFor !== null && late === waitsFor;
}

export function useAnswerWait(answer: unknown, limitMs: number): { busy: boolean; late: boolean; start(): void } {
  const [state, setState] = useState({ busy: false, late: false });
  useEffect(() => setState((current) => (current.busy ? { busy: false, late: false } : current)), [answer]);
  useEffect(() => {
    if (!state.busy) return;
    const timer = setTimeout(() => setState({ busy: false, late: true }), limitMs);
    return () => clearTimeout(timer);
  }, [state.busy, limitMs]);
  return { ...state, start: () => setState({ busy: true, late: false }) };
}

export function BusyButton({ busy = false, busyText, onClick, disabled, children, ...rest }: BusyButtonProps) {
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const mounted = useRef(true);
  const button = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const on = busy || running;
  const [atOnce] = useState(busy);
  const late = useLate(on ? 'busy' : null, busyDelayMs) || (on && atOnce);
  useLayoutEffect(() => {
    if (on || !focused.current) return;
    focused.current = false;
    if (document.activeElement === null || document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [on]);
  return (
    <>
      <button
        ref={button}
        type="button"
        {...rest}
        disabled={disabled === true || on}
        aria-busy={on || undefined}
        data-late={late || undefined}
        onClick={(event) => {
          focused.current = event.currentTarget === document.activeElement;
          setFailed(null);
          const result = onClick?.(event);
          if (!(result instanceof Promise)) return;
          setRunning(true);
          void result
            .catch((error: unknown) => mounted.current && setFailed(error instanceof Error ? error.message : String(error)))
            .finally(() => mounted.current && setRunning(false));
        }}
      >
        {late && <Spinner className="size-3.5" />}
        {late && busyText !== undefined ? busyText : children}
      </button>
      {failed !== null && (
        <span role="alert" className="min-w-0 text-red">
          {failed}
        </span>
      )}
    </>
  );
}
