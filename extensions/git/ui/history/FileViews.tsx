import { useEffect, useRef } from 'react';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { BlameView } from '../blame/BlameView.tsx';
import { usePagePlace } from '../place.ts';
import { HistoryView } from './HistoryView.tsx';
import { focusView } from './parts.tsx';
import { closeFileView, closeFileViews, openFileView, useFileViews } from './views.ts';

function selectedFile(): string | null {
  const page = document.querySelector('[data-testid="git-page"]');
  const scope = document.activeElement?.closest('[data-git-region], [data-large-view]') ?? page;
  const row = scope?.querySelector('[data-git-files] [aria-selected="true"][aria-label]:not([aria-expanded])') ?? page?.querySelector('[data-git-files] [aria-selected="true"][aria-label]:not([aria-expanded])');
  return row?.getAttribute('aria-label') ?? null;
}

export function FileViews(region: RegionProps) {
  const { page } = region;
  const views = useFileViews();
  const view = views.at(-1) ?? null;
  const shown = view !== null && view.repo === page.repo;
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const place = usePagePlace(anchor, shown);
  const latest = useRef(region);
  latest.current = region;

  useEffect(() => {
    const open = (kind: 'blame' | 'history') => () => {
      const { page: now } = latest.current;
      const file = selectedFile();
      if (now.repo === null || file === null) return;
      const rev = now.view === 'commits' ? (now.commit ?? 'HEAD') : 'HEAD';
      openFileView(kind === 'blame' ? { repo: now.repo, kind, path: file, rev } : { repo: now.repo, kind, path: file, from: rev, lines: null, folder: false });
    };
    const when = (): boolean => latest.current.page.repo !== null && selectedFile() !== null;
    const offs = [registerCommand('file-history', { when, run: open('history') }), registerCommand('blame', { when, run: open('blame') })];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  useEffect(() => {
    if (view !== null && !shown) closeFileViews();
  }, [page.repo]);

  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (shown) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body && box.current?.contains(active) !== true) before.current ??= active;
      focusView(box.current);
    } else if (before.current !== null) {
      if (before.current.isConnected) before.current.focus();
      before.current = null;
    }
  }, [shown, place !== null, view?.id]);

  if (!shown || place === null) return <span ref={anchor} hidden />;
  return (
    <>
      <span ref={anchor} hidden />
      <div
        ref={box}
        role="dialog"
        aria-label={view.kind === 'blame' ? 'Blame' : 'File history'}
        data-large-view=""
        data-keeps-esc=""
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          closeFileView();
        }}
        style={place}
        className="fixed z-40 flex min-h-0 flex-col bg-raised outline-none [--diff-ground:var(--raised)]"
      >
        {views.map((item) => (
          <div key={item.id} data-view-shown={item === view ? '' : undefined} className={`absolute inset-0 flex flex-col bg-raised ${item === view ? '' : 'invisible'}`}>
            {item.kind === 'blame' ? <BlameView region={region} path={item.path} rev={item.rev} /> : <HistoryView region={region} path={item.path} from={item.from} lines={item.lines} folder={item.folder} />}
          </div>
        ))}
      </div>
    </>
  );
}
