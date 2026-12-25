import { useEffect, useRef, useState } from 'react';
import type { z } from '@harness/extension-api';
import type { TreeEntry } from '../../shared.ts';
import { folderMenu, treeFileMenu } from '../changes/file-menu.ts';
import { baseName, errorText, folderName, repoPathOf, sizeText } from '../FileList.tsx';
import { FileView } from '../FileTree.tsx';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { phoneMenu } from './menus.ts';
import { Bar, Empty, ErrorNote, Glyph, menuAt, openItem, Rows, Scroll } from './parts.tsx';
import { pop, push, useTop, type ScreenProps } from './stack.ts';
import { useWrap, wrapEntry } from './wrap.ts';

type Entry = z.infer<typeof TreeEntry>;

const rowHeight = 48;

const kept = new Map<string, Entry[]>();

export function Tree({ region, screen }: ScreenProps<'tree'>) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const shown = useTop();
  const wrap = useWrap();
  const area = useRef<HTMLDivElement>(null);
  const top = repoPathOf(api, page.repo);
  const { rev, path, file } = screen;
  const key = JSON.stringify([repo, rev, path]);
  const [state, setState] = useState<{ entries: Entry[] | null; error: string | null }>({ entries: kept.get(key) ?? null, error: null });
  useEffect(() => {
    if (file || kept.has(key)) return;
    let live = true;
    api.call('tree', { repo, rev, path }).then(
      ({ entries }) => {
        kept.set(key, entries);
        if (kept.size > 60) kept.delete(kept.keys().next().value ?? '');
        if (live) setState({ entries, error: null });
      },
      (error: unknown) => live && setState({ entries: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [api, key, file]);
  const place = `at ${rev.slice(0, 7)}`;
  const folder = folderName(path);
  const { entries, error } = state;
  if (file) {
    return (
      <div data-testid="phone-file-view" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col border-t border-line [&_[data-testid=file-view]>div:first-child]:hidden' : 'hidden'}>
        <Bar api={api} title={baseName(path)} sub={[place, folder].filter(Boolean).join(' · ')} back={() => pop()} menu={[[wrapEntry(wrap), { id: 'folder', label: 'Show Its Folder', run: () => push({ kind: 'tree', rev, path: folder, file: false }) }], ...phoneMenu(api, treeFileMenu({ region, top }, rev, path))]} />
        <FileView region={region} rev={rev} path={path} look={{ wrap, fontSize: 12 }} />
      </div>
    );
  }
  return (
    <div data-testid="phone-tree" className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <Bar api={api} title={path === '' ? 'Files' : baseName(path)} sub={[place, folder].filter(Boolean).join(' · ')} back={() => pop()} menu={path === '' ? [] : phoneMenu(api, folderMenu({ region, top }, path, rev))} />
      <Scroll area={area} keep={`tree:${key}`} ready={entries !== null} label="Files of the commit" className="border-t border-line">
        {error !== null ? (
          <ErrorNote text={error} />
        ) : entries === null ? (
          <api.Wait text="Loading the files…" className="px-3 py-4 text-md" />
        ) : entries.length === 0 ? (
          <Empty>This folder is empty.</Empty>
        ) : (
          <Rows
            count={entries.length}
            heightOf={rowHeight}
            keyOf={(index) => entries[index]?.path ?? String(index)}
            render={(index) => {
              const entry = entries[index] as Entry;
              const inner = entry.type === 'tree';
              return (
                <button
                  type="button"
                  disabled={entry.type === 'commit'}
                  onClick={() => push({ kind: 'tree', rev, path: entry.path, file: !inner })}
                  onContextMenu={(event) => {
                    if (entry.type === 'commit') return;
                    event.preventDefault();
                    openItem(api, entry.name, phoneMenu(api, inner ? folderMenu({ region, top }, entry.path, rev) : treeFileMenu({ region, top }, rev, entry.path)), menuAt(event));
                  }}
                  className="flex h-full w-full items-center gap-3 border-b border-line px-3 text-left active:bg-hover"
                >
                  <SidebarIcon name={inner ? 'folder' : entry.type === 'commit' ? 'submodule' : 'changes'} className={`size-4.5 flex-none ${inner ? 'text-muted' : 'text-faint'}`} />
                  <span className="min-w-0 flex-1 truncate text-md">{entry.name}</span>
                  {entry.size !== null && <span className="flex-none text-sm text-faint">{sizeText(entry.size)}</span>}
                  {inner && <Glyph name="right" className="size-4 text-faint" />}
                </button>
              );
            }}
          />
        )}
      </Scroll>
    </div>
  );
}
