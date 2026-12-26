import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { showCommit } from '../CommitList.tsx';
import { commitMenu } from '../commit-menu.ts';
import { commitFileMenu } from '../changes/file-menu.ts';
import { Avatar, dateInZone, MessageText, revOf, specOf, type Target } from '../Details.tsx';
import { baseName, filtered, repoPathOf } from '../FileList.tsx';
import { AvatarPicture } from '../github/Picture.tsx';
import { keepLast } from '../kept.ts';
import { refChips, RefChip, stashChip } from '../refLabels.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { applyStash, dropStashes, stashMenu } from '../stash/actions.tsx';
import { FileRow } from './Changes.tsx';
import { shortTime } from './CommitRow.tsx';
import { rowOfSha } from './log.ts';
import { commitFirst, fileFirst, phoneMenu } from './menus.ts';
import { Bar, Dock, Empty, ErrorNote, Glyph, ListHead, openItem, openRows, Rows, Scroll } from './parts.tsx';
import { pop, push, useTop } from './stack.ts';
import { useTarget, type Details } from './target.ts';

const fileHeight = 54;
const filterFrom = 15;
const linesMost = 6;

const short = (sha: string): string => sha.slice(0, 7);

function Person({ region, name, person, first }: { region: RegionProps; name: string | null; person: Details['author']; first: boolean }) {
  const { api } = region;
  const menu = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const entries: MenuEntry[] = [
      { id: 'copy-name', label: 'Copy the Name', run: () => api.copy(person.name) },
      { id: 'copy-email', label: `Copy ${person.email}`, run: () => api.copy(person.email) },
    ];
    openRows(api, person.name, [entries], { x: box.left, y: box.bottom });
  };
  return (
    <button type="button" onClick={menu} className="flex min-h-11 w-full items-center gap-2.5 px-3 text-left active:bg-hover">
      {first && (
        <AvatarPicture api={api} email={person.email} className="size-8 rounded-[3px]">
          <Avatar name={person.name} size="size-8 text-sm" />
        </AvatarPicture>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-md text-text">
          {name !== null && <span className="text-muted">{name} </span>}
          {person.name}
        </span>
        <span className="truncate text-sm text-faint">{`${dateInZone(person.time, person.zone)} · ${shortTime(person.time)}`}</span>
      </span>
    </button>
  );
}

function Message({ region, details }: { region: RegionProps; details: Details }) {
  const [open, setOpen] = useState(false);
  const long = details.body.split('\n').length > linesMost || details.body.length > 420;
  return (
    <div className="px-3 pt-3 pb-1 select-text">
      <p className="text-lg leading-6 font-semibold [overflow-wrap:anywhere] text-text">
        <MessageText text={details.subject} onCommit={(sha) => showCommit(region, sha)} />
      </p>
      {details.body !== '' && (
        <p className={`mt-1.5 text-md [overflow-wrap:anywhere] whitespace-pre-wrap text-muted ${long && !open ? 'line-clamp-6' : ''}`}>
          <MessageText text={details.body} onCommit={(sha) => showCommit(region, sha)} />
        </p>
      )}
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="h-11 text-md text-acc2">
          {open ? 'Show less' : 'Show the whole message'}
        </button>
      )}
    </div>
  );
}

export function Commit({ region, target }: { region: RegionProps; target: Target }) {
  const { api, page } = region;
  const shown = useTop();
  const area = useRef<HTMLDivElement>(null);
  const top = repoPathOf(api, page.repo);
  const { details, files, error } = useTarget(region, target);
  const refs = keepLast('refs', page.repo, api.useData('refs', page.repo));
  const [filter, setFilter] = useState('');
  const spec = specOf(target);
  const stash = target.kind === 'commit' && target.stash === true;
  const stashRow = stash ? refs?.stashes.find((item) => item.sha === target.sha) : undefined;
  const known = useRef(false);
  known.current ||= stashRow !== undefined;
  const gone = known.current && stashRow === undefined;
  useLayoutEffect(() => {
    if (gone && shown) pop();
  }, [gone, shown]);
  const title = target.kind === 'range' ? 'Two commits' : target.kind === 'local' ? 'Commit and local changes' : stash ? (stashRow === undefined ? 'Stash' : `Stash ${stashRow.index}`) : `Commit ${short(target.sha)}`;
  const list = files === null ? [] : filtered(files, filter);
  const sub = target.kind === 'range' ? `${short(target.from)} → ${short(target.to)}` : target.kind === 'local' ? `${short(target.sha)} → now` : files === null ? null : `${files.length.toLocaleString('en-US')} ${files.length === 1 ? 'file' : 'files'}`;
  const sha = target.kind === 'commit' ? target.sha : null;
  const entries = (): MenuEntry[][] => (sha === null ? [] : stash ? phoneMenu(api, stashMenu(region, sha)) : phoneMenu(api, commitMenu(region, [sha], rowOfSha(page.repo ?? '', sha)), commitFirst));
  const browse: MenuEntry[] = target.kind === 'local' ? [] : [{ id: 'browse', label: 'Browse the Files', run: () => push({ kind: 'tree', rev: revOf(target), path: '', file: false }) }];
  const chips = details === null ? [] : [...(stashRow === undefined ? [] : [stashChip(stashRow.sha, refs)].filter((chip) => chip !== null)), ...refChips(details.refs, refs, false)];
  const head: ReactNode =
    details === null ? null : (
      <>
        <Message region={region} details={details} />
        {chips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 py-1.5">
            {chips.map((chip) => (
              <RefChip key={`${chip.label.kind}:${chip.label.name}`} chip={{ ...chip, current: false }} color={null} />
            ))}
          </div>
        )}
        <Person region={region} name={null} person={details.author} first />
        {details.committer !== null && <Person region={region} name="Committed by" person={details.committer} first={false} />}
        <div className="flex flex-wrap items-center gap-x-1 border-b border-line pr-1 pb-1 pl-3 text-sm text-faint">
          <api.CopyButton aria-label="Copy the commit ID" text={details.sha} className="flex h-11 items-center rounded-[3px] pr-2 font-mono text-muted active:bg-hover">
            <span className="flex items-center gap-1.5">
              {short(details.sha)}
              <Glyph name="copy" className="size-4" />
            </span>
          </api.CopyButton>
          <span className="flex-1" />
          {details.parents.length > 0 && <span>{details.parents.length === 1 ? 'Parent' : 'Parents'}</span>}
          {details.parents.map((parent) => (
            <button key={parent.sha} type="button" title={parent.subject} onClick={() => showCommit(region, parent.sha)} className="h-11 rounded-[3px] px-2 font-mono text-acc2 active:bg-hover">
              {short(parent.sha)}
            </button>
          ))}
        </div>
      </>
    );
  return (
    <div data-testid="phone-commit-screen" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar api={api} title={title} sub={sub} back={() => pop()} menu={[browse, ...entries()]} />
      <Scroll area={area} keep={`commit:${page.repo ?? ''}:${JSON.stringify(spec)}`} ready={files !== null} label="Commit" className="border-t border-line">
        {error !== null && files === null ? (
          <ErrorNote text={error} />
        ) : details === null && target.kind === 'commit' ? (
          <api.Wait text="Loading the commit…" className="px-3 py-4 text-md" />
        ) : (
          <>
            {head}
            {files === null ? (
              <api.Wait text="Loading the files…" className="px-3 py-4 text-md" />
            ) : files.length === 0 ? (
              <Empty>{target.kind === 'commit' && (details?.parents.length ?? 0) > 1 ? 'This merge changed no file.' : 'No file changed.'}</Empty>
            ) : (
              <>
                <ListHead name={files.length === 1 ? 'Changed file' : 'Changed files'} count={files.length} />
                {files.length > filterFrom && (
                  <div className="px-2 pb-2">
                    <label className="sheet-find">
                      <SidebarIcon name="search" className="text-faint" />
                      <input aria-label="Filter the files" placeholder="Filter the files" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
                    </label>
                  </div>
                )}
                {list.length === 0 && <p className="px-3 py-2 text-sm text-faint">No file fits the filter.</p>}
                <Rows
                  count={list.length}
                  heightOf={fileHeight}
                  keyOf={(index) => list[index]?.path ?? String(index)}
                  render={(index) => {
                    const file = list[index];
                    if (file === undefined) return null;
                    return <FileRow file={file} onOpen={() => push({ kind: 'file', target, path: file.path })} onMenu={(at) => openItem(api, baseName(file.path), phoneMenu(api, commitFileMenu({ region, top }, spec, file, (path) => push({ kind: 'tree', rev: revOf(target), path, file: true })), fileFirst), at)} end={<Glyph name="right" className="mx-3 size-4 text-faint" />} />;
                  }}
                />
              </>
            )}
          </>
        )}
      </Scroll>
      {stash && (
        <Dock>
          <button type="button" className="btn btn-secondary h-11 flex-1 text-md" onClick={() => dropStashes(region, [target.sha])}>
            Delete…
          </button>
          <button type="button" className="btn btn-primary h-11 flex-1 text-md" onClick={() => applyStash(region, target.sha)}>
            Apply…
          </button>
        </Dock>
      )}
    </div>
  );
}
