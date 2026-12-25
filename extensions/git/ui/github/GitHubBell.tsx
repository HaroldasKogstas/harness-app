import { useRef, useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { ToolbarButton } from '../toolbar/button.tsx';
import { waitTexts } from '../dialog/texts.ts';
import { commitDate } from '../CommitList.tsx';

export function GitHubBell({ api }: RegionProps) {
  const data = api.useData('githubNotices');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const unread = data?.rows.filter((row) => row.unread).length ?? 0;
  return (
    <div ref={box} className="relative flex flex-none">
      <ToolbarButton label="GitHub" name="GitHub notifications" icon="bell" badge={unread} onClick={() => setOpen(!open)} />
      {open && <Notices api={api} box={box} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Notices({ api, box, onClose }: { api: RegionProps['api']; box: { current: HTMLDivElement | null }; onClose(): void }) {
  const data = api.useData('githubNotices');
  api.usePopup(onClose, () => [box.current]);
  return (
    <div role="menu" aria-label="GitHub notifications" className="absolute top-full right-0 z-50 mt-1 flex max-h-[60vh] w-[380px] flex-col gap-0.5 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 shadow-[var(--shadow-float)]">
      <p className="type-module-title px-2 pt-1 pb-1 text-faint">GitHub notifications</p>
      {data === undefined || (!data.on && data.off === null) ? (
        <api.Wait text={waitTexts.github} className="px-2 py-1" />
      ) : !data.on ? (
        <p data-testid="github-off" className="px-2 py-1 text-faint">
          {data.off}
        </p>
      ) : data.rows.length === 0 ? (
        <p className="px-2 py-1 text-faint">No notifications.</p>
      ) : (
        data.rows.map((row) => (
          <button
            key={row.id}
            type="button"
            role="menuitem"
            disabled={row.url === null}
            title={row.url ?? row.title}
            onClick={() => {
              if (row.url !== null) window.open(row.url, '_blank');
              onClose();
            }}
            className="flex w-full min-w-0 items-start gap-2 rounded-[3px] px-2 py-1 text-left outline-none hover:bg-hover focus:bg-hover"
          >
            <span aria-label={row.unread ? 'Unread' : undefined} role={row.unread ? 'img' : undefined} className={`mt-1.5 size-1.5 flex-none rounded-full ${row.unread ? 'bg-acc' : ''}`} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={`truncate text-base ${row.unread ? 'text-text' : 'text-muted'}`}>{row.title}</span>
              <span className="truncate font-mono text-xs text-faint">
                {row.repo} · {row.kind} · {commitDate(row.time)}
              </span>
            </span>
          </button>
        ))
      )}
    </div>
  );
}
