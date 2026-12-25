import { createContext, use } from 'react';
import { peerKey } from './devices/sidebar.ts';
import { Icon } from './icons.tsx';
import type { Starter, Starters } from './startedBy.ts';

export const StartedContext = createContext<{ of: Starters; open(sessionId: string): void }>({ of: new Map(), open: () => {} });

export const useStarter = (sessionId: string, device: string | null = null): Starter | null => use(StartedContext).of.get(device === null ? sessionId : peerKey(device, sessionId)) ?? null;

export function AgentMark({ starter }: { starter: Starter }) {
  return (
    <span data-testid="started-mark" role="img" aria-label={starter.text} title={starter.text} className="inline-flex flex-none text-muted">
      <Icon name="agent" className="size-3" />
    </span>
  );
}

export function StartedMark({ sessionId, device = null }: { sessionId: string; device?: string | null }) {
  const starter = useStarter(sessionId, device);
  return starter === null ? null : <AgentMark starter={starter} />;
}

export function StartedLine({ sessionId, className = '' }: { sessionId: string; className?: string }) {
  const { open } = use(StartedContext);
  const starter = useStarter(sessionId);
  if (starter === null) return null;
  const { opens, text } = starter;
  const look = `flex max-w-full min-w-0 items-center gap-1 ${className}`;
  const face = (
    <>
      <Icon name="agent" className="size-3 flex-none" />
      <span className="truncate">{text}</span>
    </>
  );
  return opens === null ? (
    <span data-testid="started-line" title={text} className={look}>
      {face}
    </span>
  ) : (
    <button type="button" data-testid="started-line" title={`${text}\nOpen that Session`} onClick={() => open(opens)} className={`${look} rounded-[3px] hover:text-text`}>
      {face}
    </button>
  );
}

export function MutedMark({ on }: { on: boolean | undefined }) {
  if (on !== true) return null;
  return (
    <span data-testid="muted-mark" role="img" aria-label="Notifications are muted" title="Notifications are muted" className="inline-flex flex-none text-faint">
      <Icon name="bellOff" className="size-3" />
    </span>
  );
}
