import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { z } from '@harness/extension-api';
import type { Conflict as ConflictData } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { localFileMenu } from '../changes/file-menu.ts';
import { confirm } from '../confirm.tsx';
import { plans4 } from '../dialog/plans.ts';
import { baseName, errorText, folderName, repoPathOf, type Changed } from '../FileList.tsx';
import { ImageDiff } from '../ImageDiff.tsx';
import { keepIn, keepLast } from '../kept.ts';
import { markResolved, resolveUsing } from '../merger/actions.tsx';
import { buildResult, choiceOf, parseConflicts, type Chunk, type Order } from '../merger/parse.ts';
import { fileFirst, phoneMenu } from './menus.ts';
import { Bar, Dock, ErrorNote, Glyph, Scroll } from './parts.tsx';
import { pop, swap, useTop, type ScreenProps } from './stack.ts';

type Loaded = z.infer<typeof ConflictData>;
type Side = 'ours' | 'theirs';

const around = 3;

const shownRows = 300;

type Picks = ReadonlyMap<number, readonly Side[]>;

const noPicks: Picks = new Map();

const picked = new Map<string, { text: string | null; picks: Picks }>();

const openEnd = (text: string | null | undefined): boolean => text != null && text !== '' && !text.endsWith('\n');

const shownLine = (line: string): string => line.replace(/\r?\n$/, '') || ' ';

function Lines({ lines, className }: { lines: readonly string[]; className: string }) {
  return (
    <pre className={`px-3 font-mono text-xs leading-[1.55] [overflow-wrap:anywhere] whitespace-pre-wrap ${className}`}>
      {lines.map((line, index) => (
        <span key={index} className="block">
          {shownLine(line)}
        </span>
      ))}
    </pre>
  );
}

function SideBlock({ name, note, lines, on, onPick }: { name: string; note: string; lines: readonly string[]; on: boolean; onPick(): void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={`Use ${name}`} onClick={onPick} className={`block w-full overflow-hidden rounded-lg border text-left ${on ? 'border-acc bg-tint' : 'border-line2 active:bg-hover'}`}>
      <span className="flex h-9 items-center gap-2 px-3 text-sm">
        <span aria-hidden="true" className={`grid size-4.5 flex-none place-items-center rounded-full border ${on ? 'border-acc bg-acc text-on-grad' : 'border-faint'}`}>
          {on && <span className="size-1.5 rounded-full bg-on-grad" />}
        </span>
        <span className="min-w-0 truncate font-semibold text-text">{name}</span>
        <span className="flex-none text-faint">{note}</span>
      </span>
      {lines.length === 0 ? <span className="block px-3 pb-2 text-sm text-faint">No lines: it removes this part.</span> : <Lines lines={lines} className="pb-2 text-text" />}
    </button>
  );
}

const orderOf = (picked: ReadonlySet<Side> | undefined, first: Side | undefined): Order | null => {
  if (picked === undefined || picked.size === 0) return null;
  if (picked.size === 2) return first === 'theirs' ? 'theirs-ours' : 'ours-theirs';
  return picked.has('ours') ? 'ours' : 'theirs';
};

export function Conflict({ region, screen }: ScreenProps<'conflict'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  const top = repoPathOf(api, page.repo);
  const status = keepLast('status', page.repo, api.useData('status', page.repo));
  const files = status?.conflicted ?? [];
  const at = files.findIndex((file) => file.path === screen.path);
  const last = useRef(0);
  if (at !== -1) last.current = at;
  const [data, setData] = useState<{ path: string; loaded: Loaded | null; error: string | null }>({ path: '', loaded: null, error: null });
  const [round, setRound] = useState(0);
  const [picks, setPicks] = useState<Picks>(noPicks);
  const id = `${repo}:${screen.path}`;
  useEffect(() => {
    let live = true;
    api.call('conflict', { repo, path: screen.path }).then(
      (loaded) => live && setData({ path: screen.path, loaded, error: null }),
      (error: unknown) => live && setData({ path: screen.path, loaded: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, screen.path, round]);
  useEffect(() => {
    if (area.current !== null) area.current.scrollTop = 0;
  }, [screen.path]);
  const gone = status != null && at === -1;
  useEffect(() => {
    if (!gone) return;
    const next = files[Math.min(last.current, files.length - 1)];
    if (next === undefined) pop(screen.id);
    else swap(screen.id, { kind: 'conflict', path: next.path });
  }, [gone, files]);
  const loaded = data.path === screen.path ? data.loaded : null;
  const error = data.path === screen.path ? data.error : null;
  useLayoutEffect(() => {
    const kept = loaded === null ? undefined : picked.get(id);
    setPicks(kept !== undefined && kept.text === loaded?.result ? kept.picks : noPicks);
  }, [id, loaded]);
  const choose = (next: Picks): void => {
    setPicks(next);
    keepIn(picked, id, { text: loaded?.result ?? null, picks: next });
  };
  const parsed = useMemo(() => (loaded === null || loaded.kind !== 'text' || loaded.result === null || loaded.ours === null || loaded.theirs === null ? null : parseConflicts(loaded.result, { ours: openEnd(loaded.ours.text), theirs: openEnd(loaded.theirs.text) })), [loaded]);
  const total = parsed?.conflicts.length ?? 0;
  const names = loaded?.names ?? { ours: 'ours', theirs: 'theirs' };
  const notes = keepLast('repo', page.repo, api.useData('repo', page.repo))?.state?.kind === 'rebase' ? { ours: 'new base', theirs: 'your commit' } : { ours: 'mine', theirs: 'theirs' };
  const done = [...picks.values()].filter((sides) => sides.length > 0).length;
  const pick = (index: number, side: Side) => (): void => {
    const now = picks.get(index) ?? [];
    choose(new Map(picks).set(index, now.includes(side) ? now.filter((item) => item !== side) : [...now, side]));
  };
  const save = async (): Promise<void> => {
    if (parsed === null || loaded === null) return;
    const choices = parsed.conflicts.map((conflict, index) => {
      const sides = picks.get(index) ?? [];
      const order = orderOf(new Set(sides), sides[0]);
      return order === null ? null : choiceOf(conflict, order);
    });
    const text = buildResult(parsed, choices, loaded.crlf ? '\r\n' : '\n');
    try {
      let answer = await api.call('conflictSave', { repo, path: screen.path, text, was: loaded.result });
      if ('changed' in answer) {
        if (!(await confirm(plans4.changedOnDisk(screen.path)))) return setRound((count) => count + 1);
        answer = await api.call('conflictSave', { repo, path: screen.path, text });
      }
      if ('changed' in answer) return;
      if (answer.operation.state === 'done') picked.delete(id);
      else api.notice(answer.operation.failure ?? 'git could not save the file.');
    } catch (failure) {
      api.notice(errorText(failure));
    }
  };
  const step = (by: 1 | -1) => (): void => {
    const next = files[at + by];
    if (next !== undefined) swap(screen.id, { kind: 'conflict', path: next.path });
  };
  const file: Changed = files[at] ?? { path: screen.path, oldPath: null, status: 'U', submodule: false, mode: null };
  const whole = (side: Side): ReactNode => {
    const label = loaded?.[side] === null ? 'Delete the file' : loaded?.[side === 'ours' ? 'theirs' : 'ours'] === null ? 'Keep the file' : `Use ${names[side]}`;
    return (
      <api.BusyButton className="btn btn-secondary h-11 min-w-0 flex-1 px-2 text-md" aria-label={total > 0 ? `Take the whole file from ${names[side]}` : label} busyText="Resolving…" onClick={() => resolveUsing(region, [screen.path], side, label === 'Delete the file')}>
        <span className="truncate">{total > 0 ? names[side] : label}</span>
      </api.BusyButton>
    );
  };
  const blocks: ReactNode[] = [];
  if (parsed !== null) {
    let index = 0;
    parsed.chunks.forEach((chunk: Chunk, place) => {
      if (chunk.kind === 'same') return;
      const number = index++;
      const before = parsed.chunks[place - 1];
      const after = parsed.chunks[place + 1];
      const sides = picks.get(number) ?? [];
      blocks.push(
        <section key={number} aria-label={`Conflict ${number + 1}`} className="flex flex-col gap-1.5 border-b border-line px-3 py-3">
          <h2 className="text-sm font-semibold text-muted">{`Conflict ${number + 1} of ${total}`}</h2>
          {before?.kind === 'same' && <Lines lines={before.lines.slice(-around)} className="text-faint" />}
          <SideBlock name={names.ours} note={notes.ours} lines={chunk.ours} on={sides.includes('ours')} onPick={pick(number, 'ours')} />
          <SideBlock name={names.theirs} note={notes.theirs} lines={chunk.theirs} on={sides.includes('theirs')} onPick={pick(number, 'theirs')} />
          {after?.kind === 'same' && <Lines lines={after.lines.slice(0, around)} className="text-faint" />}
        </section>,
      );
    });
  }
  const left = loaded === null || (loaded.ours === null) === (loaded.theirs === null) ? null : ((loaded.ours ?? loaded.theirs)?.text ?? null);
  const leftRows = left === null ? [] : left.split('\n');
  const says = (side: Side): string => (loaded === null ? '' : loaded[side] === null ? `${names[side]} deleted this file.` : loaded.base === null ? `${names[side]} added this file.` : `${names[side]} changed this file.`);
  return (
    <div data-testid="phone-conflict" data-path={screen.path} className={shown ? 'phone-docked flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar
        api={api}
        title={baseName(screen.path)}
        sub={[files.length > 1 ? `${at + 1} of ${files.length}` : 'Conflict', folderName(screen.path)].filter(Boolean).join(' · ')}
        back={() => pop()}
        actions={
          files.length > 1 ? (
            <>
              <button type="button" data-repeat aria-label="Previous conflict file" disabled={at <= 0} onClick={step(-1)}>
                <Glyph name="up" />
              </button>
              <button type="button" data-repeat aria-label="Next conflict file" disabled={at >= files.length - 1} onClick={step(1)}>
                <Glyph name="down" />
              </button>
            </>
          ) : undefined
        }
        menu={phoneMenu(api, localFileMenu({ region, top }, 'conflicted', [file], new Set()).map((group) => group.filter((entry) => entry.id !== 'merger')), [['mark-resolved', 'reset-conflict'], ...fileFirst])}
      />
      <Scroll area={area} keep={`conflict:${repo}:${screen.path}`} ready={false} label="Conflicts of the file" className="border-t border-line">
        {error !== null ? (
          <ErrorNote text={error}>
            <button type="button" className="btn btn-secondary" onClick={() => setRound(round + 1)}>
              Try again
            </button>
          </ErrorNote>
        ) : loaded === null ? (
          <api.Wait text="Reading the conflict…" className="px-3 py-4 text-md" />
        ) : total > 0 ? (
          blocks
        ) : (
          <div className="flex flex-col gap-2 px-3 py-4 text-md text-muted">
            <p>{says('ours')}</p>
            <p>{says('theirs')}</p>
            {loaded.kind === 'image' && <ImageDiff api={api} path={screen.path} old={loaded.ours?.blob ?? null} now={loaded.theirs?.blob ?? null} names={{ old: names.ours, now: names.theirs }} />}
            {left !== null && (
              <div className="-mx-3 mt-2 border-t border-line pt-2">
                <Lines lines={leftRows.slice(0, shownRows)} className="text-text" />
                {leftRows.length > shownRows && <p className="px-3 pt-2 text-sm text-faint">{`${(leftRows.length - shownRows).toLocaleString('en-US')} more lines`}</p>}
              </div>
            )}
            {parsed !== null && (
              <>
                <p>The file has no conflict marks.</p>
                <api.BusyButton className="btn btn-primary h-11 self-start px-4 text-md" busyText="Saving…" onClick={() => markResolved(region, [screen.path])}>
                  Mark as resolved
                </api.BusyButton>
              </>
            )}
          </div>
        )}
      </Scroll>
      {loaded !== null && (
        <Dock className="flex-wrap gap-x-2 gap-y-1.5 px-3 py-2">
          {done > 0 ? (
            <>
              <span className="min-w-0 flex-1 truncate text-md text-muted">{`${done} of ${total} chosen`}</span>
              <button type="button" className="btn btn-secondary h-11 px-4 text-md" onClick={() => choose(noPicks)}>
                Clear
              </button>
              <api.BusyButton className="btn btn-primary h-11 px-4 text-md" busyText="Saving…" disabled={done < total} onClick={save}>
                Resolve
              </api.BusyButton>
            </>
          ) : (
            <>
              {total > 0 && <span className="basis-full text-sm text-muted">Or take the whole file from</span>}
              {whole('ours')}
              {whole('theirs')}
            </>
          )}
        </Dock>
      )}
    </div>
  );
}
