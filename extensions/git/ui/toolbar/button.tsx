import type { MouseEvent, ReactNode } from 'react';

export type ToolbarIconName = 'sidebar' | 'appearance' | 'launch' | 'folder' | 'console' | 'stash' | 'fetch' | 'pull' | 'push' | 'branch' | 'workspace' | 'bell';

const paths: Record<ToolbarIconName, ReactNode> = {
  sidebar: <path d="M2 3h12v10H2ZM6 3v10M3.5 5.5h1M3.5 7.5h1" />,
  appearance: <path d="M2 3h12v10H2ZM2 6.5h12M7 6.5V13" />,
  launch: <path d="M9 2 4 9h4l-1 5 5-7H8l1-5Z" />,
  folder: <path d="M2 4.5h4l1.5 1.5H14v6.5H2Z" />,
  console: (
    <>
      <path d="M2 3h12v10H2Z" />
      <path d="m5 7 2 1.5L5 10M8.5 10.5H11" />
    </>
  ),
  stash: (
    <>
      <path d="M2.5 9.5h11v3.5h-11Z" />
      <path d="M8 2.5v5M5.5 5 8 7.5 10.5 5" />
    </>
  ),
  fetch: (
    <>
      <path d="M3 10.5a5 5 0 0 0 10 0" />
      <path d="M8 2.5v7M5.5 7 8 9.5 10.5 7" />
    </>
  ),
  pull: <path d="M8 2.5v10M4 8.5l4 4 4-4" />,
  push: <path d="M8 13.5v-10M4 7.5l4-4 4 4" />,
  branch: (
    <>
      <path d="M5 3v10M5 9c0-2 6-1 6-4" />
      <circle cx="11" cy="4" r="1.5" />
      <circle cx="5" cy="13" r="1.5" />
    </>
  ),
  workspace: (
    <>
      <path d="M2.5 3.5h4.5v4h-4.5ZM9 3.5h4.5v4H9ZM2.5 9.5h4.5v3.5h-4.5ZM9 9.5h4.5v3.5H9Z" />
    </>
  ),
  bell: (
    <>
      <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3Z" />
      <path d="M6.5 14h3" />
    </>
  ),
};

export function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" className="size-4">
      {paths[name]}
    </svg>
  );
}

export const noRepo = 'Open a Repo first.';

export type ToolbarButtonProps = { label: string; name?: string; icon: ToolbarIconName; off?: string; badge?: number; hint?: string; keys?: readonly string[]; arrowLabel?: string; arrowOff?: string; onClick?(event: MouseEvent<HTMLButtonElement>): void; onArrow?(event: MouseEvent<HTMLButtonElement>): void };

export function ToolbarButton({ label, name = label, icon, off, badge, hint, keys = [], arrowLabel, arrowOff, onClick, onArrow }: ToolbarButtonProps) {
  const title = `${name}${keys[0] === undefined ? '' : ` (${keys[0]})`}`;
  const button = (
    <button
      type="button"
      title={off ?? (hint === undefined ? title : `${title}\n${hint}`)}
      aria-label={badge !== undefined && badge > 0 ? `${name} ${badge}` : name}
      aria-disabled={off !== undefined}
      onClick={off === undefined ? onClick : undefined}
      className={`relative flex h-[38px] min-w-[34px] flex-none flex-col @max-[940px]/gittools:shrink items-center justify-center gap-0.5 rounded-[3px] px-2.5 @max-[700px]/gittools:min-w-7 @max-[700px]/gittools:px-1 text-xs text-muted ${off === undefined ? 'hover:bg-hover hover:text-text' : 'opacity-45'}`}
    >
      <ToolbarIcon name={icon} />
      <span className="max-w-full truncate leading-none @max-[940px]/gittools:hidden">{label}</span>
      {badge !== undefined && badge > 0 && <span className="absolute top-0.5 right-1 rounded-[3px] bg-active px-1 font-mono text-2xs leading-[14px] text-text">{badge}</span>}
    </button>
  );
  if (onArrow === undefined) return button;
  return (
    <div className="flex min-w-0 flex-none items-stretch @max-[940px]/gittools:shrink">
      {button}
      <button type="button" aria-label={arrowLabel ?? `More: ${label}`} title={arrowOff ?? arrowLabel ?? `More: ${label}`} aria-disabled={arrowOff !== undefined} onClick={arrowOff === undefined ? onArrow : undefined} className={`flex h-[38px] w-5 flex-none items-center justify-center rounded-[3px] text-muted @max-[700px]/gittools:w-4 ${arrowOff === undefined ? 'hover:bg-hover hover:text-text' : 'opacity-45'}`}>
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-3.5 flex-none">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
    </div>
  );
}
