import { useEffect, useRef } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { registerCommand } from '../commands.ts';
import { applyStashNow, openSaveStash, rememberStashes } from '../stash/actions.tsx';
import { noRepo, ToolbarButton } from './button.tsx';

const listed = 10;

export function StashButton(props: RegionProps) {
  const { api, page } = props;
  const repo = page.repo;
  const stashes = api.useData('refs', repo)?.stashes;
  const counts = api.useData('repo', repo)?.counts;
  const drop = api.useSetting('applyStashDelete');
  const keysOf = api.useKeys();
  const live = useRef(props);
  live.current = props;
  const empty = counts != null && counts.staged + counts.unstaged + counts.untracked + counts.conflicted === 0;
  const off = repo === null ? noRepo : empty ? 'There are no local changes to stash.' : undefined;
  useEffect(() => {
    if (repo !== null && stashes !== undefined) rememberStashes(repo, stashes);
  }, [repo, stashes]);
  useEffect(() => registerCommand('stash-save', { when: () => live.current.page.repo !== null, run: () => openSaveStash(live.current, null) }), []);
  return (
    <ToolbarButton
      label="Stash"
      icon="stash"
      keys={keysOf(`${api.name}.stash-save`)}
      {...(off === undefined ? {} : { off })}
      onClick={() => openSaveStash(props, null)}
      arrowLabel="Git stashes"
      {...(repo === null ? { arrowOff: noRepo } : {})}
      onArrow={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const newest: MenuEntry[] = (stashes ?? []).slice(0, listed).map((stash) => ({ id: `stash:${stash.sha}`, label: stash.message, run: () => applyStashNow(props, stash.sha, drop) }));
        api.openMenu({
          label: 'Git stashes',
          at: { x: rect.left, y: rect.bottom },
          groups: [
            [
              { id: 'stash-save', label: 'Save Stash…', hint: `${api.name}.stash-save`, ...(off === undefined ? {} : { off }), run: () => openSaveStash(props, null) },
              { id: 'stash-snapshot', label: 'Save Snapshot…', ...(off === undefined ? {} : { off }), run: () => openSaveStash(props, null, true) },
            ],
            newest.length === 0 ? [{ id: 'none', label: 'No Git stashes', off: 'This Repo has no Git stashes.' }] : [{ id: 'apply', label: 'Apply a Stash', heading: true }, ...newest],
          ],
        });
      }}
    />
  );
}
