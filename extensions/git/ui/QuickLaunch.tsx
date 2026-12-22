import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { commandApplies, registerCommand, runRegistered, s3Commands, s4Commands } from './commands.ts';
import { showCommit } from './CommitList.tsx';
import { folderName, messageOf, openRepoAt } from './OpenPage.tsx';
import type { RegionProps } from './Page.tsx';
import { showRepoTab } from './RepoTabs.tsx';
import { useRowInView } from './row-in-view.ts';
import { checkoutRef } from './branch/actions.tsx';
import { useFileHistoryItems } from './history/actions.tsx';
import { quickLaunchCommands } from './commands/actions.tsx';

type Item = { id: string; kind: string; label: string; detail: string; run(): Promise<string | null> | string | null };

export type QuickLaunchMode = 'all' | 'branches';

const shownMost = 60;
const notListed = new Set(['quick-checkout', 'paste-patch', 'commit-push', 'rebase-pick', 'rebase-reword', 'rebase-edit', 'rebase-squash', 'rebase-fixup', 'rebase-drop', 'rebase-move-up', 'rebase-move-down', 'go-to-line']);

let shown: QuickLaunchMode | null = null;
const listeners = new Set<() => void>();

export function setQuickLaunch(next: boolean, mode: QuickLaunchMode = 'all'): void {
  shown = next ? mode : null;
  for (const listener of listeners) listener();
}


const ofEachKind = 8;

function firstOfEachKind(items: readonly Item[]): Item[] {
  const counts = new Map<string, number>();
  return items.filter((item) => {
    const count = (counts.get(item.kind) ?? 0) + 1;
    counts.set(item.kind, count);
    return count <= ofEachKind;
  });
}

export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.toLowerCase().replace(/\s+/g, '');
  if (needle === '') return 0;
  const hay = text.toLowerCase();
  const at = hay.indexOf(needle);
  if (at >= 0) return 1000 - at + (at === 0 || /[\\/ _.:-]/.test(hay[at - 1] ?? '') ? 200 : 0);
  let score = 0;
  let from = 0;
  let last = -2;
  for (const char of needle) {
    const found = hay.indexOf(char, from);
    if (found < 0) return null;
    score += found === last + 1 ? 8 : 1;
    if (found === 0 || /[\\/ _.:-]/.test(hay[found - 1] ?? '')) score += 6;
    last = found;
    from = found + 1;
  }
  return score - hay.length / 100;
}

function itemScore(query: string, item: Item): number | null {
  const label = fuzzyScore(query, item.label);
  if (label !== null) return label + 2000;
  const needle = query.trim().toLowerCase();
  const at = item.detail.toLowerCase().indexOf(needle);
  return at < 0 ? null : 500 - at;
}

export function QuickLaunch(region: RegionProps) {
  const open = useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => shown,
  );
  useEffect(() => {
    const off = registerCommand('quick-launch', { run: () => setQuickLaunch(true) });
    return () => {
      off();
      setQuickLaunch(false);
    };
  }, []);
  return open !== null ? <QuickLaunchBox key={open} {...region} mode={open} onClose={() => setQuickLaunch(false)} /> : null;
}

function QuickLaunchBox({ onClose, mode, ...region }: RegionProps & { mode: QuickLaunchMode; onClose(): void }) {
  const { api, page, setPage } = region;
  const tabs = api.useData('tabs');
  const offers = api.useData('offers');
  const refs = api.useData('refs', page.repo);
  const [query, setQuery] = useState('');
  const historyItems = useFileHistoryItems(region, query);
  const keysOf = api.useKeys();
  const [selected, setSelected] = useState(0);
  const [byKey, setByKey] = useState(false);
  const list = useRowInView(byKey ? selected : -1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  api.usePopup(onClose, () => [box.current]);
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if ((document.activeElement === null || document.activeElement === document.body) && before instanceof HTMLElement) before.focus({ preventScroll: true });
    },
    [before],
  );
  const view = page.view === 'open' ? 'commits' : page.view;
  const short = (sha: string): string => sha.slice(0, 8);
  const show = (sha: string) => () => {
    showCommit(region, sha);
    return null;
  };

  const commands = [...s3Commands, ...s4Commands]
    .filter((command) => !notListed.has(command.name) && commandApplies(command.name))
    .map(
      (command): Item => ({
        id: `command:${command.name}`,
        kind: 'Command',
        label: command.title,
        detail: keysOf(`${api.name}.${command.name}`).join(', '),
        run: async () => {
          onClose();
          await runRegistered(command.name);
          return null;
        },
      }),
    );
  const checkout = (ref: string, kind: 'local' | 'remote') => async () => {
    onClose();
    await checkoutRef(region, ref, kind);
    return null;
  };
  const branchItems: Item[] = [
    ...(refs?.branches ?? []).map((branch): Item => ({ id: `branch:${branch.name}`, kind: 'Branch', label: branch.name, detail: short(branch.sha), run: mode === 'branches' ? checkout(`refs/heads/${branch.name}`, 'local') : show(branch.sha) })),
    ...(refs?.remotes ?? []).flatMap((remote) =>
      remote.branches.map((branch): Item => ({ id: `remote:${remote.name}/${branch.name}`, kind: 'Remote', label: `${remote.name}/${branch.name}`, detail: short(branch.sha), run: mode === 'branches' ? checkout(`refs/remotes/${remote.name}/${branch.name}`, 'remote') : show(branch.sha) })),
    ),
  ];
  const items: Item[] =
    mode === 'branches'
      ? branchItems
      : [
    ...(tabs?.tabs ?? []).map(
      (tab): Item => ({
        id: `repo:${tab.id}`,
        kind: 'Repo',
        label: tab.name,
        detail: `${tab.path}${tab.branch === null ? '' : ` · ${tab.branch}`}`,
        run: () => {
          showRepoTab(region, tab);
          return null;
        },
      }),
    ),
    ...(offers?.rows ?? []).map(
      (offer): Item => ({
        id: `offer:${offer.source}:${offer.path}`,
        kind: 'Open',
        label: offer.name,
        detail: offer.path,
        run: async () => {
          const opened = await openRepoAt(api, offer.path);
          if ('error' in opened) return opened.error;
          setPage({ repo: opened.repo, name: folderName(offer.path), view, commit: null });
          return null;
        },
      }),
    ),
    ...branchItems,
    ...(refs?.tags ?? []).map((tag): Item => ({ id: `tag:${tag.name}`, kind: 'Tag', label: tag.name, detail: short(tag.sha), run: show(tag.sha) })),
    ...(refs?.stashes ?? []).map((stash): Item => ({ id: `stash:${stash.index}`, kind: 'Stash', label: stash.message, detail: `stash@{${stash.index}}`, run: show(stash.sha) })),
    ...commands,
    ...quickLaunchCommands(region).map(
      (command): Item => ({
        id: `custom:${command.id}`,
        kind: 'Command',
        label: command.label,
        detail: 'Custom command',
        run: () => {
          onClose();
          command.run();
          return null;
        },
      }),
    ),
    ...historyItems,
  ];
  const ranked =
    query.trim() === ''
      ? (mode === 'branches' ? items : firstOfEachKind(items)).slice(0, shownMost)
      : items
          .map((item) => ({ item, score: itemScore(query, item) }))
          .filter((entry): entry is { item: Item; score: number } => entry.score !== null)
          .sort((one, two) => two.score - one.score)
          .slice(0, shownMost)
          .map((entry) => entry.item);
  const current = Math.min(selected, Math.max(0, ranked.length - 1));

  async function run(item: Item | undefined): Promise<void> {
    if (item === undefined || busy !== null) return;
    setBusy(item.id);
    setError(null);
    let failed: string | null;
    try {
      failed = await item.run();
    } catch (caught) {
      failed = messageOf(caught);
    }
    setBusy(null);
    if (failed === null) onClose();
    else setError(failed);
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setByKey(true);
      setSelected(Math.max(0, Math.min(ranked.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void run(ranked[current]);
    }
  }

  return (
    <div ref={box} role="dialog" aria-label="Quick Launch" className="absolute top-14 left-1/2 z-40 flex max-h-[min(480px,70%)] w-[min(600px,90%)] -translate-x-1/2 flex-col rounded-[3px] border border-line2 bg-raised shadow-[var(--shadow-find)]">
      <input
        autoFocus
        aria-label={mode === 'branches' ? 'Quick checkout: a branch' : 'Quick Launch: a Repo, a branch, a tag, a Git stash, or a command'}
        placeholder={mode === 'branches' ? 'Check out a branch' : 'Open a Repo, show a branch, a tag, or a Git stash, or run a command'}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(0);
        }}
        onKeyDown={onKey}
        className="field m-2 h-8 flex-none px-2 text-[13px]"
      />
      {error !== null && <p className="px-3 pb-2 text-[12px] text-red">{error}</p>}
      <div ref={list} role="listbox" aria-label="Quick Launch items" onMouseDown={(event) => event.preventDefault()} className="min-h-0 flex-1 overflow-y-auto pb-1">
        {ranked.length === 0 ? (
          <p className="px-3 py-2 text-faint">{tabs === undefined || offers === undefined ? 'Looking for repositories…' : 'Nothing matches.'}</p>
        ) : (
          ranked.map((item, index) => (
            <div
              key={item.id}
              role="option"
              aria-selected={index === current}
              onPointerMove={() => {
                if (index === current) return;
                setByKey(false);
                setSelected(index);
              }}
              onClick={() => void run(item)}
              className={`flex h-8 cursor-pointer items-center gap-3 px-3 ${index === current ? 'bg-tint text-text' : 'text-muted'}`}
            >
              <span className="w-14 flex-none text-[11px] text-faint">{item.kind}</span>
              <span title={item.label} className="max-w-[70%] min-w-0 flex-none truncate font-mono text-[12.5px] text-text">{item.label}</span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-faint">{item.detail}</span>
              {busy === item.id && <api.Wait text={item.kind === 'Open' ? `Opening ${item.label}...` : 'Opening…'} className="flex-none text-[11.5px]" />}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
