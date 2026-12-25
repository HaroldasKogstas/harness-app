import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { DiffFile, z } from '@harness/extension-api';
import type { BlameBand } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { commitDate, showCommit } from '../CommitList.tsx';
import { closeLargeView } from '../Details.tsx';
import { useDiffOptions } from '../FileList.tsx';
import { AgeMark, ReadState, selectedLines, TimeLine, useViewFocus, ViewHeader } from '../history/parts.tsx';
import { baseOf, closeFileView, closeFileViews, openFileView, timeRange, useJob } from '../history/views.ts';

type Band = z.infer<typeof BlameBand>;
type Step = { rev: string; path: string };

const gutterWidth = 300;

export function BlameView({ region, path, rev }: { region: RegionProps; path: string; rev: string }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const [trail, setTrail] = useState<{ steps: Step[]; at: number }>({ steps: [{ rev, path }], at: 0 });
  const step = trail.steps[trail.at] ?? { rev, path };
  const { job, error: startError, again } = useJob(api, () => api.call('blame', { repo, rev: step.rev, path: step.path }), JSON.stringify([repo, step.rev, step.path]));
  const data = api.useData('blameLines', job);
  const options = useDiffOptions(api, 'history');
  const [picked, setPicked] = useState<string | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  const [goTo, setGoTo] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const goBox = useRef<HTMLInputElement>(null);
  const text = data?.text ?? null;
  const file = useMemo<DiffFile | null>(() => {
    if (text === null || text.length === 0) return null;
    return { path: step.path, hunks: [{ oldStart: 1, oldLines: text.length, newStart: 1, newLines: text.length, lines: text.map((line) => ` ${line}`) }], binary: false };
  }, [job, text?.length ?? -1]);
  const bands = data?.lines ?? [];
  const byLine = useMemo(() => {
    const out = new Int32Array(text?.length ?? 0).fill(-1);
    bands.forEach((band, index) => {
      for (let line = band.from - 1; line < band.from - 1 + band.count && line < out.length; line++) out[line] = index;
    });
    return out;
  }, [data]);
  const range = useMemo(() => timeRange(bands.map((band) => band.time)), [data]);
  const chosen = picked === null ? null : (bands.find((band) => band.sha === picked) ?? null);
  useViewFocus(file !== null);

  useEffect(() => {
    setPicked(null);
    setMark(null);
  }, [step.rev, step.path]);

  const scrollToLine = (line: number): void => {
    const box = scroller.current;
    if (box === null || text === null) return;
    const target = Math.max(1, Math.min(text.length, line));
    setMark(target);
    box.scrollTop = Math.max(0, (target - 1) * options.fontSize * 1.55 - box.clientHeight / 2);
    requestAnimationFrame(() => box.querySelector<HTMLElement>(`[data-row="${target - 1}"]`)?.scrollIntoView?.({ block: 'center' }));
  };
  const openGoTo = (): void => {
    setGoTo('');
    setTimeout(() => goBox.current?.focus(), 0);
  };
  const live = useRef({ openGoTo });
  live.current = { openGoTo };
  useEffect(() => registerCommand('go-to-line', { when: () => text !== null, run: () => live.current.openGoTo() }), [text !== null]);

  const go = (next: Step): void => setTrail((current) => ({ steps: [...current.steps.slice(0, current.at + 1), next], at: current.at + 1 }));
  const move = (by: 1 | -1): void => setTrail((current) => ({ ...current, at: Math.max(0, Math.min(current.steps.length - 1, current.at + by)) }));
  const showInList = (sha: string): void => {
    closeFileViews();
    closeLargeView();
    showCommit(region, sha);
  };
  const before = (band: Band): void => {
    if (band.previous !== null) go({ rev: band.previous.sha, path: band.previous.path });
  };

  const gutter = (_line: unknown, index: number) => {
    const at = byLine[index] ?? -1;
    const band = at < 0 ? undefined : bands[at];
    const first = band !== undefined && band.from - 1 === index;
    const lit = band !== undefined && band.sha === picked;
    return (
      <span
        role={band === undefined ? undefined : 'button'}
        title={band === undefined ? undefined : `${band.sha.slice(0, 7)} · ${band.author} · ${commitDate(band.time)}\n${band.subject}`}
        onClick={band === undefined ? undefined : () => setPicked(band.sha === picked ? null : band.sha)}
        style={{ width: gutterWidth }}
        className={`flex h-full min-w-0 cursor-default items-stretch gap-2 border-r border-line font-sans text-sm ${first && index > 0 ? 'border-t' : ''} ${lit ? 'bg-tint' : band === undefined ? '' : 'hover:bg-hover'} ${mark === index + 1 ? 'shadow-[inset_0_0_0_1px_var(--acc2)]' : ''}`}
      >
        {band === undefined ? <span className="w-[3px] flex-none" /> : <AgeMark time={band.time} range={range} className="w-[3px] flex-none" />}
        {first && (
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="flex-none font-mono text-acc2">{band.sha.slice(0, 7)}</span>
            <span className="min-w-0 flex-1 truncate text-muted">{band.author}</span>
            <span className="flex-none pr-2 text-faint">{commitDate(band.time).split(' ').slice(0, 3).join(' ')}</span>
          </span>
        )}
      </span>
    );
  };

  const lineMenu = (line: { now: number | null }, at: { x: number; y: number }): void => {
    const number = line.now ?? 1;
    const band = bands[byLine[number - 1] ?? -1];
    const lines = selectedLines(scroller.current, number);
    api.openMenu({
      label: 'Blame line',
      at,
      groups: [
        [
          { id: 'history-lines', label: lines[0] === lines[1] ? 'History of This Line' : `History of Lines ${lines[0]}–${lines[1]}`, run: () => openFileView({ repo, kind: 'history', path: step.path, from: step.rev, lines, folder: false }) },
          { id: 'copy', label: 'Copy', ...(window.getSelection()?.isCollapsed !== false ? { off: 'No text is selected.' } : {}), run: () => api.copy(window.getSelection()?.toString() ?? '') },
        ],
        band === undefined
          ? []
          : [
              { id: 'show', label: 'Show in the Commit List', run: () => showInList(band.sha) },
              { id: 'before', label: 'Blame the Commit Before', ...(band.previous === null ? { off: 'This commit added these lines.' } : {}), run: () => before(band) },
              { id: 'copy-sha', label: 'Copy Commit SHA', run: () => api.copy(band.sha) },
            ],
      ],
    });
  };

  const onGoKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      const line = Number(goTo);
      if (Number.isInteger(line) && line > 0) scrollToLine(line);
      setGoTo(null);
      scroller.current?.focus();
    } else if (event.key === 'Escape') {
      setGoTo(null);
      scroller.current?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const done = data?.done ?? startError !== null;
  const error = startError ?? data?.error ?? null;
  const known = bands.reduce((sum, band) => sum + band.count, 0);
  return (
    <div data-testid="blame-view" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ViewHeader title="Blame" path={step.path} onClose={closeFileView}>
        <span className="flex-none font-mono text-sm text-faint">{step.rev.length === 40 ? step.rev.slice(0, 7) : step.rev}</span>
        <ReadState api={api} file={baseOf(step.path)} done={done} error={error} {...(text === null ? {} : { count: `${known.toLocaleString('en-US')} of ${text.length.toLocaleString('en-US')} lines` })} onCancel={() => job !== null && void api.call('cancelJob', { job })} onAgain={again} />
        <TimeLine range={range} />
        <span className="flex flex-none items-center gap-1">
          <button type="button" title="Back: the blame before" aria-label="Back" disabled={trail.at === 0} onClick={() => move(-1)} className="btn btn-secondary h-7 px-2 disabled:opacity-50">
            ←
          </button>
          <button type="button" title="Forward" aria-label="Forward" disabled={trail.at >= trail.steps.length - 1} onClick={() => move(1)} className="btn btn-secondary h-7 px-2 disabled:opacity-50">
            →
          </button>
        </span>
        {goTo === null ? (
          <button type="button" disabled={text === null} onClick={openGoTo} className="btn btn-secondary h-7 flex-none disabled:opacity-50">
            Go to line
          </button>
        ) : (
          <input ref={goBox} aria-label="Go to line" placeholder={`Line, 1 to ${text?.length ?? 1}`} inputMode="numeric" value={goTo} onChange={(event) => setGoTo(event.target.value.replace(/\D/g, ''))} onKeyDown={onGoKey} onBlur={() => setGoTo(null)} data-keeps-esc="" className="field h-7 w-[130px] flex-none px-2 text-sm" />
        )}
      </ViewHeader>
      <div ref={scroller} tabIndex={-1} data-view-main="" data-testid="blame-lines" className="min-h-0 flex-1 overflow-auto outline-none">
        {file !== null ? (
          <api.DiffView file={file} layout="unified" syntax={options.syntax} fontSize={options.fontSize} tabWidth={options.tabWidth} showWhitespace={options.showWhitespace} gutter={gutter} onLineMenu={lineMenu} />
        ) : done ? (
          <p className={`px-3 py-2 text-base ${error === null ? 'text-faint' : 'text-red'}`}>{error ?? 'The file is empty.'}</p>
        ) : (
          <api.Wait text={`Reading the history of ${baseOf(step.path)}…`} className="px-3 py-2" />
        )}
      </div>
      {chosen !== null && (
        <div data-testid="blame-commit" className="flex flex-none items-center gap-3 border-t border-line bg-tint px-3 py-2">
          <AgeMark time={chosen.time} range={range} className="h-8 w-1 flex-none rounded-[2px]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-text">{chosen.subject}</p>
            <p className="truncate font-mono text-sm text-muted">{`${chosen.sha.slice(0, 7)} · ${chosen.author} · ${commitDate(chosen.time)}`}</p>
          </div>
          <button type="button" onClick={() => showInList(chosen.sha)} className="btn btn-secondary h-7 flex-none">
            Show in the commit list
          </button>
          <button type="button" disabled={chosen.previous === null} title={chosen.previous === null ? 'This commit added these lines.' : `Blame ${chosen.previous.sha.slice(0, 7)}`} onClick={() => before(chosen)} className="btn btn-secondary h-7 flex-none disabled:opacity-50">
            Blame the commit before
          </button>
          <button type="button" onClick={() => openFileView({ repo, kind: 'history', path: step.path, from: step.rev, lines: null, folder: false })} className="btn btn-secondary h-7 flex-none">
            File history
          </button>
        </div>
      )}
    </div>
  );
}
