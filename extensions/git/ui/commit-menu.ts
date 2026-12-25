import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from './Page.tsx';
import type { LogRow } from './Graph.tsx';
import { commitDate } from './CommitList.tsx';
import { openNewBranch, openNewTag } from './branch/actions.tsx';
import { knownOf } from './branch/state.ts';
import { openInteractiveRebase, quickRebase } from './rebase/actions.tsx';
import { checkoutCommit, openCherryPick, openMerge, openRebase, openReset, openRevert, undoCommit } from './merge/actions.tsx';
import { hasRemote, repoFacts } from './merge/facts.ts';
import { compareToLocal, copyPatch, savePatch } from './patch/actions.tsx';
import { openOnWeb, openPush } from './remote/actions.tsx';
import { bisectMenu } from './bisect/actions.tsx';
import { claudeCommitEntries } from './claude/actions.tsx';
import { customCommands } from './commands/actions.tsx';
import { moreMenu } from './more.ts';
import { stashMenu } from './stash/actions.tsx';
import { defaultView, refMenu, type View } from './sidebar/menus.ts';

async function commitInfo(region: RegionProps, repo: string, sha: string): Promise<string> {
  const details = await region.api.call('commitDetails', { repo, sha });
  const message = [details.subject, details.body].filter((part) => part.trim() !== '').join('\n\n');
  return [`SHA: ${details.sha}`, `Author: ${details.author.name} <${details.author.email}>`, `Date: ${commitDate(details.author.time)}`, '', message].join('\n');
}

const refOf = (label: LogRow['refs'][number]): string | null => (label.kind === 'branch' ? `refs/heads/${label.name}` : label.kind === 'remote' ? `refs/remotes/${label.name}` : label.kind === 'tag' ? `refs/tags/${label.name}` : null);

const refsInMenu = 5;

export function refRows(region: RegionProps, row: LogRow | undefined): MenuEntry[] {
  const repo = region.page.repo;
  if (repo === null || row === undefined) return [];
  const { view, refs } = knownOf(repo);
  const patchView = (patch: Partial<View>): void => void region.api.call('setView', { repo, patch });
  const tracked = new Set(row.refs.flatMap((label) => (label.kind === 'branch' ? [refs?.branches.find((branch) => branch.name === label.name)?.upstream ?? null] : [])));
  const rows = row.refs.flatMap((label): MenuEntry[] => {
    const ref = refOf(label);
    return ref === null || (label.kind === 'remote' && tracked.has(label.name)) ? [] : [{ id: `ref:${ref}`, label: label.name, groups: refMenu({ region, view: view ?? defaultView, patchView, picked: [], place: 'commit' }, ref) }];
  });
  return rows.length > refsInMenu ? [{ id: 'refs', label: `${rows.length} Branches and Tags`, items: rows }] : rows;
}

export function commitMenu(region: RegionProps, shas: readonly string[], row?: LogRow, extra: MenuEntry[][] = []): MenuEntry[][] {
  const { api, page } = region;
  const repo = page.repo;
  const sha = row?.sha ?? page.commit ?? shas[0];
  if (repo === null || sha === undefined) return [];
  const all = shas.length > 0 ? [...shas] : [sha];
  const oldestFirst = all.length > 1 && page.commits.length === all.length ? [...page.commits] : all;
  const hint = (name: string): string => `${api.name}.${name}`;
  const copies: MenuEntry[] = [
    { id: 'copy-id', label: all.length === 1 ? 'Copy Commit SHA' : 'Copy Commit SHAs', hint: hint('copy'), run: () => api.copy(oldestFirst.join('\n')) },
    { id: 'copy-info', label: 'Copy Commit Info', hint: hint('copy-info'), run: async () => api.copy((await Promise.all(oldestFirst.map((item) => commitInfo(region, repo, item)))).join('\n\n')) },
  ];
  if (row?.kind === 'stash') {
    const [first = [], second = [], ...rest] = stashMenu(region, sha);
    return [first, second, [{ id: 'compare-local', label: 'Compare to Local Changes', run: () => compareToLocal(region, sha) }], copies, ...rest, moreMenu(extra)];
  }
  if (all.length > 1) return manyMenu(region, oldestFirst, copies, extra);
  const data = repoFacts(repo);
  const current = data?.head.branch ?? null;
  const branch = `'${current ?? 'HEAD'}'`;
  const isHead = data?.head.sha === sha;
  const onHead = row?.onHead ?? isHead;
  const onBranch = { off: `The commit is on ${branch} already.` };
  const named = row?.refs.find((label) => label.kind === 'branch' && !label.current)?.name ?? row?.refs.find((label) => label.kind === 'tag')?.name ?? row?.refs.find((label) => label.kind === 'remote')?.name ?? sha;
  const root = row?.parents.length === 0 ? { off: 'The commit has no parent.' } : {};
  const custom = customCommands(region, { kind: 'commit', sha });
  const claude = claudeCommitEntries(region, [sha]);
  const rebase: MenuEntry[] =
    onHead
      ? [
          {
            id: 'interactive-rebase',
            label: 'Interactive Rebase',
            groups: [
              [{ id: 'rebase-to-here', label: `Interactively Rebase ${branch} to Here…`, ...(isHead ? { off: `It is the last commit of ${branch}.` } : {}), run: () => openInteractiveRebase(region, sha) }],
              [
                { id: 'quick', label: 'Quick Actions', heading: true },
                { id: 'reword', label: 'Reword…', run: () => quickRebase(region, 'reword', [sha]) },
                { id: 'edit', label: 'Edit…', run: () => quickRebase(region, 'edit', [sha]) },
                { id: 'squash', label: 'Squash into Parent…', ...root, run: () => quickRebase(region, 'squash', [sha]) },
                { id: 'fixup', label: 'Fixup into Parent…', ...root, run: () => quickRebase(region, 'fixup', [sha]) },
                { id: 'drop', label: 'Drop…', danger: true, run: () => quickRebase(region, 'drop', [sha]) },
              ],
            ],
          },
        ]
      : [
          { id: 'merge-into', label: `Merge into ${branch}…`, run: () => openMerge(region, named) },
          { id: 'rebase-here', label: `Rebase ${branch} to Here…`, run: () => openRebase(region, named) },
          { id: 'interactive-rebase', label: `Interactively Rebase ${branch} to Here…`, off: `The commit is not on ${branch}.` },
        ];
  return [
    refRows(region, row),
    [
      { id: 'new-branch', label: 'New Branch…', hint: hint('new-branch'), run: () => openNewBranch(region, sha) },
      { id: 'new-tag', label: 'New Tag…', hint: hint('new-tag'), run: () => openNewTag(region, sha) },
    ],
    current === null ? [] : rebase,
    current === null ? [] : [{ id: 'reset', label: `Reset ${branch} to Here…`, run: () => openReset(region, sha) }],
    [
      { id: 'checkout-commit', label: 'Checkout Commit…', run: () => checkoutCommit(region, sha) },
      { id: 'cherry-pick', label: 'Cherry-pick Commit…', ...(onHead ? onBranch : {}), run: () => openCherryPick(region, [sha]) },
      { id: 'revert', label: 'Revert Commit…', run: () => openRevert(region, sha) },
      { id: 'save-patch', label: 'Save as Patch…', run: () => savePatch(region, { shas: [sha] }) },
    ],
    [{ id: 'compare-local', label: 'Compare to Local Changes', run: () => compareToLocal(region, sha) }],
    copies,
    current !== null && isHead && row?.parents.length !== 0 ? [{ id: 'undo-commit', label: 'Undo Last Commit', run: () => undoCommit(region) }] : [],
    [
      ...(claude.length === 0 ? [] : [{ id: 'claude', label: 'Claude', items: claude }]),
      ...custom.own,
      ...moreMenu([
        [
          ...(onHead && current !== null && row?.ahead === true ? [{ id: 'push-here', label: `Push ${branch} up to Here…`, run: () => openPush(region, { branches: [current], upTo: sha }) }] : []),
          { id: 'copy-patch', label: 'Copy as Patch', run: () => copyPatch(region, { shas: [sha] }) },
          { id: 'open-web', label: 'Open on the Web', ...(hasRemote(repo) ? {} : { off: 'The Repo has no remote.' }), run: () => openOnWeb(region, { commit: sha }) },
        ],
        bisectMenu(region, sha),
        ...extra,
        custom.more,
      ]),
    ],
  ];
}

function manyMenu(region: RegionProps, oldestFirst: readonly string[], copies: MenuEntry[], extra: MenuEntry[][]): MenuEntry[][] {
  const claude = claudeCommitEntries(region, oldestFirst);
  return [
    [{ id: 'cherry-pick', label: 'Cherry-pick…', run: () => openCherryPick(region, oldestFirst) }],
    [
      { id: 'squash', label: 'Squash into Parent…', run: () => quickRebase(region, 'squash', oldestFirst) },
      { id: 'drop', label: 'Drop…', danger: true, run: () => quickRebase(region, 'drop', oldestFirst) },
    ],
    [{ id: 'save-patch', label: 'Save Commit Range as Patch…', run: () => savePatch(region, { shas: [...oldestFirst] }) }],
    claude.length === 0 ? [] : [{ id: 'claude', label: 'Claude', items: claude }],
    copies,
    moreMenu([[{ id: 'copy-patch', label: 'Copy as Patch', run: () => copyPatch(region, { shas: [...oldestFirst] }) }], ...extra]),
  ];
}
