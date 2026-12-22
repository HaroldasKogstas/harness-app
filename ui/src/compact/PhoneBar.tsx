import type { ReactNode } from 'react';
import { Icon } from '../icons.tsx';
import type { Screen } from './nav.ts';
import './phone.css';

export type PhoneParts = { viewKey: string | null; title: string; dot?: ReactNode; device?: ReactNode; onMenu?: (() => void) | undefined; tabs?: ReactNode };

export function PhoneBar({ screen, parts, lead, end, onBack }: { screen: Screen; parts: PhoneParts; lead: ReactNode; end: ReactNode; onBack(): void }) {
  return (
    <header data-testid="phone-bar" data-screen={screen} className="flex h-[50px] flex-none items-center gap-1 select-none">
      {screen === 'list' ? (
        lead
      ) : (
        <button type="button" aria-label="Back to the Session list" title="Back to the Session list" onClick={onBack} className="btn btn-plain phone-hit w-[34px] flex-none px-0">
          <Icon name="right" className="size-4 -scale-x-100" />
        </button>
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2 pl-1">
        {screen === 'view' && parts.dot}
        {screen === 'view' && parts.device}
        <span data-testid="phone-title" className="min-w-0 truncate font-semibold">
          {screen === 'list' ? 'Sessions' : parts.title}
        </span>
      </span>
      {end}
      {screen === 'view' && parts.onMenu !== undefined && (
        <button type="button" aria-label="Session menu" title="Session menu" onClick={parts.onMenu} className="btn btn-plain phone-hit w-[34px] flex-none px-0">
          <Icon name="dots" />
        </button>
      )}
    </header>
  );
}
