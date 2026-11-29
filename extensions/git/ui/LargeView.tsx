import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RegionProps } from './Page.tsx';
import { registerCommand } from './commands.ts';
import { ChangesView, closeLargeView, largeViewOpen, openLargeView, targetOf, useLargeFile, useLargeViewOpen, type LargeFile } from './Details.tsx';
import { DiffTitle, DiffToolbar, FileDiffView, useDiffOptions } from './FileList.tsx';
import { fileViewOpen } from './history/views.ts';

function LargeFileView({ region, large }: { region: RegionProps; large: LargeFile }) {
  const { api, page } = region;
  const options = useDiffOptions(api, 'large');
  const local = large.spec.kind === 'worktree' || large.spec.kind === 'index';
  const version = api.useData('status', page.repo)?.version ?? 0;
  return (
    <>
      <DiffToolbar api={api} options={options} />
      <div className="min-h-0 flex-1 overflow-auto">
        <FileDiffView api={api} repo={page.repo ?? ''} spec={large.spec} file={large.file} options={options} version={local ? version : 0} />
      </div>
    </>
  );
}

const inField = (): boolean => document.activeElement?.closest('input, textarea, select, button, [contenteditable="true"], [role="menu"], [role="dialog"]:not([data-large-view])') != null;

export function LargeView(region: RegionProps) {
  const { api, page } = region;
  const open = useLargeViewOpen();
  const large = useLargeFile();
  const box = useRef<HTMLDivElement>(null);
  const head = api.useData('repo', page.repo)?.head.sha;
  const target = targetOf(page, head, api.useData('refs', page.repo)?.stashes);
  const shown = open && page.repo !== null && (large !== null || target !== null);
  const view = useRef(page.view);
  view.current = page.view;
  useEffect(
    () =>
      registerCommand('large-view', {
        when: () => {
          const active = document.activeElement;
          if (active?.closest('[data-testid="git-page"]') == null || inField() || fileViewOpen()) return false;
          if (!largeViewOpen() && (view.current === 'changes' || active?.closest('[data-space-file]') != null)) return false;
          return largeViewOpen() || target !== null;
        },
        run: () => (largeViewOpen() ? closeLargeView() : openLargeView()),
      }),
    [target === null],
  );
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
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
  useEffect(() => {
    if (open && !shown) closeLargeView();
  }, [open, shown]);
  useEffect(() => closeLargeView, [page.repo]);
  if (!shown || place === null) return <span ref={anchor} hidden />;
  const title = target === null ? '' : target.kind === 'commit' ? target.sha.slice(0, 7) : target.kind === 'local' ? `${target.sha.slice(0, 7)} → Local Changes` : `${target.from.slice(0, 7)} → ${target.to.slice(0, 7)}`;
  return (
    <>
    <span ref={anchor} hidden />
    <div
      ref={box}
      role="dialog"
      aria-label="Large view"
      data-large-view=""
      data-keeps-esc=""
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeLargeView();
        }
      }}
      style={place}
      className="fixed z-40 flex min-h-0 flex-col bg-raised outline-none"
    >
      <div className="flex h-9 flex-none items-center gap-3 border-b border-line px-3">
        {large !== null ? (
          <DiffTitle path={large.file.path} note={large.spec.kind === 'worktree' ? 'Unstaged' : large.spec.kind === 'index' ? 'Staged' : undefined} />
        ) : (
          <>
            <span className="text-[12.5px] font-semibold text-text">Large view</span>
            <span className="font-mono text-[12px] text-muted">{title}</span>
          </>
        )}
        <span className="flex-1" />
        <button type="button" onClick={closeLargeView} className="btn btn-secondary h-7">
          Close
        </button>
      </div>
      {large !== null ? <LargeFileView region={region} large={large} /> : target !== null && <ChangesView region={{ api, page, setPage: region.setPage }} target={target} place="large" />}
    </div>
    </>
  );
}
