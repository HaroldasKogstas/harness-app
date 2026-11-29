import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { BlameView } from '../blame/BlameView.tsx';
import { HistoryView } from './HistoryView.tsx';
import { closeFileView, openFileView, useFileView } from './views.ts';

function selectedFile(): string | null {
  const page = document.querySelector('[data-testid="git-page"]');
  const scope = document.activeElement?.closest('[data-git-region], [data-large-view]') ?? page;
  const row = scope?.querySelector('[data-git-files] [aria-selected="true"][aria-label]:not([aria-expanded])') ?? page?.querySelector('[data-git-files] [aria-selected="true"][aria-label]:not([aria-expanded])');
  return row?.getAttribute('aria-label') ?? null;
}

export function FileViews(region: RegionProps) {
  const { page } = region;
  const view = useFileView();
  const shown = view !== null && view.repo === page.repo;
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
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
    if (view !== null && !shown) closeFileView();
  }, [page.repo]);

  useLayoutEffect(() => {
    const gitPage = anchor.current?.closest<HTMLElement>('[data-testid="git-page"]');
    if (!shown || gitPage == null) return;
    const measure = (): void => {
      const rect = gitPage.getBoundingClientRect();
      setPlace({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    };
    measure();
    window.addEventListener('resize', measure);
    if (typeof ResizeObserver === 'undefined') return () => window.removeEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(gitPage);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [shown]);

  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (shown) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && box.current?.contains(active) !== true) before.current = active;
      box.current?.focus();
    } else if (before.current !== null) {
      if (before.current.isConnected) before.current.focus();
      before.current = null;
    }
  }, [shown, place !== null]);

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
        className="fixed z-40 flex min-h-0 flex-col bg-raised outline-none"
      >
        {view.kind === 'blame' ? <BlameView key={view.id} region={region} path={view.path} rev={view.rev} /> : <HistoryView key={view.id} region={region} path={view.path} from={view.from} lines={view.lines} folder={view.folder} />}
      </div>
    </>
  );
}
