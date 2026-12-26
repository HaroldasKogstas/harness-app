import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiffFile, DiffLine, z } from '@harness/extension-api';
import type { BlameBand } from '../../shared.ts';
import { commitDate } from '../CommitList.tsx';
import { baseName, folderName, useDiffOptions } from '../FileList.tsx';
import { AgeMark } from '../history/parts.tsx';
import { timeRange, useJob } from '../history/views.ts';
import { Bar, Dock, Empty, ErrorNote, Glyph, openItem, RowButton } from './parts.tsx';
import { pop, push, useTop, type ScreenProps } from './stack.ts';
import { useWrap, wrapEntry } from './wrap.ts';

type Band = z.infer<typeof BlameBand>;

export function Blame({ region, screen }: ScreenProps<'blame'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const wrap = useWrap();
  const { path, rev } = screen;
  const { job, error: startError, again } = useJob(api, () => api.call('blame', { repo, rev, path }), JSON.stringify([repo, rev, path]));
  const data = api.useData('blameLines', job);
  const options = useDiffOptions(api, 'history');
  const [picked, setPicked] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const text = data?.text ?? null;
  const bands = data?.lines ?? [];
  const file = useMemo<DiffFile | null>(() => (text === null || text.length === 0 ? null : { path, hunks: [{ oldStart: 1, oldLines: text.length, newStart: 1, newLines: text.length, lines: text.map((line) => ` ${line}`) }], binary: false }), [job, text?.length ?? -1]);
  const byLine = useMemo(() => {
    const out = new Int32Array(text?.length ?? 0).fill(-1);
    bands.forEach((band, index) => out.fill(index, band.from - 1, Math.min(out.length, band.from - 1 + band.count)));
    return out;
  }, [data]);
  const range = useMemo(() => timeRange(bands.map((band) => band.time)), [data]);
  useEffect(() => setPicked(null), [rev, path]);
  const chosen = picked === null ? null : (bands.find((band) => band.sha === picked) ?? null);
  const done = data?.done ?? startError !== null;
  const error = startError ?? data?.error ?? null;
  const bandOf = (index: number): Band | undefined => bands[byLine[index] ?? -1];
  const before = (band: Band): void => {
    if (band.previous !== null) push({ kind: 'blame', path: band.previous.path, rev: band.previous.sha });
  };
  const gutter = (_line: DiffLine, index: number) => {
    const band = bandOf(index);
    const first = band !== undefined && band.from - 1 === index;
    const lit = band !== undefined && band.sha === picked;
    return (
      <span className={`flex w-[calc(7ch+12px)] items-start gap-1.5 border-r border-line text-xs ${first && index > 0 ? 'border-t' : ''} ${lit ? 'bg-tint' : ''}`}>
        {band === undefined ? <span className="w-[3px]" /> : <AgeMark time={band.time} range={range} className="w-[3px] flex-none self-stretch" />}
        {first && <span className={`truncate ${lit ? 'text-acc2' : 'text-muted'}`}>{band.sha.slice(0, 7)}</span>}
      </span>
    );
  };
  const lineMenu = (line: DiffLine, at: { x: number; y: number }): void => {
    const number = line.now ?? 1;
    const band = bandOf(number - 1);
    openItem(
      api,
      `Line ${number}`,
      [
        [
          { id: 'history-line', label: 'History of This Line', run: () => push({ kind: 'history', path, from: rev, lines: [number, number], folder: false }) },
          { id: 'copy', label: 'Copy the Line', run: () => api.copy(line.text) },
        ],
        band === undefined
          ? []
          : [
              { id: 'show', label: 'Show the Commit', run: () => push({ kind: 'commit', target: { kind: 'commit', sha: band.sha } }) },
              { id: 'before', label: 'Blame the Commit Before', ...(band.previous === null ? { off: 'This commit added these lines.' } : {}), run: () => before(band) },
              { id: 'copy-sha', label: 'Copy Commit SHA', run: () => api.copy(band.sha) },
            ],
      ],
      at,
    );
  };
  return (
    <div data-testid="phone-blame" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar
        api={api}
        title={baseName(path)}
        sub={['Blame', rev.length === 40 ? rev.slice(0, 7) : null, folderName(path)].filter(Boolean).join(' · ')}
        back={() => pop()}
        menu={[
          [
            wrapEntry(wrap),
            { id: 'history', label: 'File History', run: () => push({ kind: 'history', path, from: rev, lines: null, folder: false }) },
          ],
        ]}
      />
      {!done && file !== null && <api.Wait text="Reading the history…" className="flex-none px-3 py-1.5 text-sm" />}
      <div
        ref={area}
        className="no-scrollbar relative min-h-0 flex-1 overflow-auto overscroll-contain border-t border-line"
        onClick={(event) => {
          const row = (event.target as Element).closest<HTMLElement>('[data-row]')?.dataset['row'];
          const band = row === undefined ? undefined : bandOf(Number(row) - 1);
          if (band !== undefined) setPicked(band.sha === picked ? null : band.sha);
        }}
      >
        {file !== null ? (
          <api.DiffView file={file} layout="unified" wrap={wrap} oneNumber hunkHead={() => null} changeMarks={false} syntax={options.syntax} fontSize={12} tabWidth={options.tabWidth} gutter={gutter} onLineMenu={lineMenu} />
        ) : error !== null ? (
          <ErrorNote text={error}>
            <button type="button" className="btn btn-secondary" onClick={again}>
              Read again
            </button>
          </ErrorNote>
        ) : done ? (
          <Empty>The file is empty.</Empty>
        ) : (
          <api.Wait text={`Reading the history of ${baseName(path)}…`} className="px-3 py-4 text-md" />
        )}
      </div>
      {chosen !== null && (
        <Dock testId="phone-blame-commit" className="gap-1 py-1 pl-1">
          <button type="button" onClick={() => push({ kind: 'commit', target: { kind: 'commit', sha: chosen.sha } })} className="flex min-h-[52px] min-w-0 flex-1 flex-col justify-center rounded-[3px] px-2 text-left active:bg-hover">
            <span className="truncate text-md text-text">{chosen.subject}</span>
            <span className="truncate text-sm text-faint">{`${chosen.sha.slice(0, 7)} · ${chosen.author} · ${commitDate(chosen.time)}`}</span>
          </button>
          <RowButton label="Blame the commit before" off={chosen.previous === null} onClick={() => before(chosen)}>
            <Glyph name="undo" />
          </RowButton>
          <RowButton label="Close" onClick={() => setPicked(null)}>
            <Glyph name="x" />
          </RowButton>
        </Dock>
      )}
    </div>
  );
}
