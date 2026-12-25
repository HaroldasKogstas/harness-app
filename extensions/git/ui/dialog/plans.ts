import type { ConfirmItem, ConfirmPlan } from '../confirm.tsx';

type Commit = { sha: string; subject: string };

export type LossList = { files: ReadonlyArray<{ path: string; what: 'changed' | 'new' | 'deleted' | 'untracked' | 'resolved' }>; total: number };

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const commitItems = (commits: readonly Commit[]) => commits.map((commit) => ({ text: commit.subject, detail: commit.sha.slice(0, 7) }));
const whatTexts = { changed: 'changed', new: 'new file', deleted: 'deleted', untracked: 'untracked, in the way', resolved: 'resolved' } as const;
const lossItems = ({ files, total }: LossList): ConfirmItem[] => [...files.map((file) => ({ text: file.path, detail: whatTexts[file.what] })), ...(total > files.length ? [{ text: `and ${plural(total - files.length, 'more file')}` }] : [])];
const lossNote = ({ files, total }: LossList): string => (total === 0 ? 'No file has uncommitted changes.' : `The changes of ${plural(total, 'file')} are lost.${files.some((file) => file.what === 'untracked') ? ' git replaces an untracked file that is in the way.' : ''}`);
const leavingNote = (shown: number, more: number, phone: boolean, made = ''): string => (shown === 0 ? '' : ` ${plural(shown + more, 'commit')}${made} ${shown + more === 1 ? 'leaves' : 'leave'} the branch${more > 0 ? `, and ${more} of them are not listed` : ''}. ${phone ? '"Lost commits (reflog)" in the filter of the History' : '"Show Lost Commits (Reflog)" in the Appearance menu'} shows ${shown + more === 1 ? 'it' : 'them'} again.`);
type StepLosses = LossList & { made?: { commits: readonly Commit[]; more: number } };
const noLosses: StepLosses = { files: [], total: 0 };
const nouns = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert', am: 'patch series', bisect: 'bisect' } as const;

export const plans3 = {
  openWorktree(branch: string): ConfirmPlan {
    return { title: 'Do you want to open the worktree?', items: [], note: `Branch '${branch}' is checked out in another worktree.`, confirm: 'Open Worktree', safe: true };
  },
  worktreeFirst(branch: string, folder: string): ConfirmPlan {
    return { title: `Remove the worktree of ${branch} first?`, items: [{ text: folder }], note: `This worktree has ${branch} checked out, so git does not delete the branch. The page asks about the files of the worktree, and then about the branch.`, confirm: 'Remove the Worktree…' };
  },
  resetHard(branch: string, lost: LossList, commits: readonly Commit[], more: number, phone: boolean): ConfirmPlan {
    return { title: `Reset ${branch} hard?`, items: [...commitItems(commits), ...lossItems(lost)], note: `${lossNote(lost)}${leavingNote(commits.length, more, phone)}`, confirm: 'Reset hard' };
  },
  resetTo(branch: string, to: string, commits: readonly Commit[], more: number, phone: boolean): ConfirmPlan {
    return { title: `Reset ${branch} to ${to}?`, items: commitItems(commits), note: leavingNote(commits.length, more, phone).trim(), confirm: 'Reset' };
  },
  forcePush(branch: string, remote: string, removes: readonly Commit[], more: number): ConfirmPlan {
    return { title: `Force push ${branch}?`, items: [...commitItems(removes), ...(more > 0 ? [{ text: `and ${plural(more, 'more commit')}` }] : [])], note: removes.length > 0 ? `The push removes these commits from ${remote}.` : `The push removes no commit from ${remote}.`, confirm: 'Force push' };
  },
  deleteBranches(rows: ReadonlyArray<{ name: string; merged: boolean; only: number }>, remotes: boolean): ConfirmPlan {
    return {
      title: rows.length === 1 ? `Delete the branch ${rows[0]?.name ?? ''}?` : `Delete ${rows.length} branches?`,
      items: rows.map((row) => ({ text: row.name, detail: row.merged ? 'merged' : row.only === 0 ? 'not merged, its commits are on other refs' : `${plural(row.only, 'commit')} ${row.only === 1 ? 'is' : 'are'} only on this branch.` })),
      ...(remotes ? { note: 'The remote branches go too. Other people lose them too.' } : {}),
      confirm: 'Delete',
    };
  },
  deleteOnRemote(remote: string, names: readonly string[], kind: 'branch' | 'tag'): ConfirmPlan {
    return { title: `Delete ${names.length === 1 ? `the ${kind}` : plural(names.length, kind, kind === 'branch' ? 'branches' : 'tags')} on ${remote}?`, items: names.map((name) => ({ text: name })), note: 'Other people lose it too.', confirm: 'Delete' };
  },
  deleteTags(tags: ReadonlyArray<{ name: string; sha: string }>, remote: string | null): ConfirmPlan {
    return {
      title: tags.length === 1 ? `Delete the tag ${tags[0]?.name ?? ''}?` : `Delete ${tags.length} tags?`,
      items: tags.map((tag) => ({ text: tag.name, detail: tag.sha.slice(0, 7) })),
      ...(remote === null ? {} : { note: `The tags go on ${remote} too. Other people lose them too.` }),
      confirm: 'Delete',
    };
  },
  pruneWorktrees(rows: ReadonlyArray<{ path: string; branch: string | null; lost: number }>): ConfirmPlan {
    const lost = rows.reduce((sum, row) => sum + row.lost, 0);
    return {
      title: rows.length === 1 ? 'Forget the worktree?' : `Forget ${rows.length} worktrees?`,
      items: rows.map((row) => ({ text: row.path, detail: row.branch ?? (row.lost === 0 ? 'detached HEAD' : `${plural(row.lost, 'commit')} on no branch`) })),
      note: `${rows.length === 1 ? 'Its folder is' : 'Their folders are'} gone, so git forgets ${rows.length === 1 ? 'this worktree' : 'these worktrees'}. The branches stay.${lost === 0 ? '' : ` ${plural(lost, 'commit')} on no branch ${lost === 1 ? 'is' : 'are'} lost.`} Lock a worktree on a drive that is not connected now: git then keeps it.`,
      confirm: 'Forget',
    };
  },
  removeRemote(name: string, branches: number): ConfirmPlan {
    return { title: `Remove the remote ${name}?`, items: [{ text: name, detail: plural(branches, 'branch', 'branches') }], note: 'The remote branches of this remote go from this Repo.', confirm: 'Remove' };
  },
  abort(kind: keyof typeof nouns, done: number, lost: StepLosses = noLosses, phone = false): ConfirmPlan {
    const { commits, more } = lost.made ?? { commits: [], more: 0 };
    const files = `${lost.total === 0 ? '' : ` ${lossNote(lost)}`}${leavingNote(commits.length, more, phone, ` made in this ${nouns[kind]}`)}`;
    const note = kind === 'merge' ? `${lost.total === 0 ? 'You resolved and staged nothing in this merge yet.' : lossNote(lost)} Changes that are not staged stay.` : `The work of this ${nouns[kind]} is lost.${files}`;
    return { title: `Abort the ${nouns[kind]}?`, items: [...(done === 0 ? [] : [{ text: `${plural(done, 'step')} done` }]), ...commitItems(commits), ...lossItems(lost)], note, confirm: 'Abort' };
  },
  skip(kind: keyof typeof nouns, commit: Commit | null, lost: LossList = noLosses): ConfirmPlan {
    return { title: kind === 'am' ? 'Skip this patch?' : 'Skip this commit?', items: [...(commit === null ? [] : commitItems([commit])), ...lossItems(lost)], note: `The ${nouns[kind]} goes on without it.${lost.total === 0 ? '' : ` ${lossNote(lost)}`}`, confirm: 'Skip' };
  },
  renameRemoteBranch(from: string, to: string): ConfirmPlan {
    return { title: 'Rename the remote branch?', items: [{ text: `${from} → ${to}` }], note: 'The page pushes the new name and deletes the old one on the remote. Other people lose the old name.', confirm: 'Rename', plain: true };
  },
  trustFolder(folder: string): ConfirmPlan {
    return { title: 'Trust this folder?', items: [{ text: folder }], note: 'Another Windows account owns this repository. The page adds the folder to safe.directory of your git config.', confirm: 'Trust', plain: true };
  },
  pushFirst(branch: string, remote: string): ConfirmPlan {
    return { title: 'Push the branch first?', items: [{ text: branch }], note: `The branch is not on ${remote}. A pull request needs it there.`, confirm: 'Push', safe: true };
  },
  stashAndPull(output: string): ConfirmPlan {
    const files = [...output.matchAll(/^\t(.+?)\r?$/gm)].map((match) => ({ text: match[1] ?? '' }));
    return { title: 'Your local changes are in the way', items: files, note: 'All your local changes go into a stash, and they come back after the pull.', confirm: 'Stash and Pull', safe: true };
  },
  checkoutDiscard(lost: LossList): ConfirmPlan {
    return { title: 'Discard the changes for the checkout?', items: lossItems(lost), note: `${lossNote(lost)} ${lost.files.some((file) => file.what === 'untracked') ? 'Other untracked files stay.' : 'Untracked files stay.'}`, confirm: 'Discard and check out' };
  },
};

export const plans4 = {
  lfsPrune(items: readonly string[]): ConfirmPlan {
    return { title: 'Prune Git LFS files?', items: items.map((text) => ({ text })), note: 'These local copies of Git LFS files go. The remote keeps them.', confirm: 'Prune' };
  },
  lfsRemove(items: readonly string[]): ConfirmPlan {
    return { title: 'Remove Git LFS from this repository?', items: items.map((text) => ({ text })), note: 'The Git LFS hooks and filters go from this repository. The files stay.', confirm: 'Remove' };
  },
  submoduleDelete(folder: string, lost: LossList): ConfirmPlan {
    return { title: `Delete the submodule ${folder}?`, items: lossItems(lost), note: `Its folder goes. ${lossNote(lost)}`, confirm: 'Delete' };
  },
  submoduleDiscard(folder: string, lost: LossList, commits: readonly Commit[]): ConfirmPlan {
    const left = commits.length === 0 ? '' : ` The submodule goes back to its recorded commit, and the ${commits.length === 1 ? 'commit' : 'commits'} above ${commits.length === 1 ? 'is' : 'are'} on no branch then.`;
    return { title: `Discard the changes of the submodule ${folder}?`, items: [...commitItems(commits), ...lossItems(lost)], note: `${lossNote(lost)}${left} Untracked files stay.`, confirm: 'Discard' };
  },
  dropCommits(commits: readonly Commit[]): ConfirmPlan {
    return { title: commits.length === 1 ? 'Drop the commit?' : `Drop ${commits.length} commits?`, items: commitItems(commits), note: 'The branch loses the changes of these commits.', confirm: 'Drop' };
  },
  overwriteEdits(files: readonly string[], action: string): ConfirmPlan {
    return { title: files.length === 1 ? 'Drop your edits of this file?' : `Drop your edits of ${files.length} files?`, items: files.map((file) => ({ text: file })), note: 'You changed the text since git stopped at the conflict. Your changes are lost.', confirm: action };
  },
  takeSide(name: string, edited: readonly string[], gone: readonly string[]): ConfirmPlan {
    const lost = edited.length === 0 ? '' : `You changed ${edited.length === 1 ? 'one file' : `${edited.length} files`} since git stopped at the conflict. These changes are lost. `;
    const deleted = gone.length === 0 ? '' : `${name} deleted ${gone.length === 1 ? 'one file' : `${gone.length} files`}, so ${gone.length === 1 ? 'it goes' : 'they go'} here too.`;
    return { title: `Resolve using ${name}?`, items: [...edited.map((file) => ({ text: file, detail: gone.includes(file) ? 'your changes, deleted' : 'your changes' })), ...gone.flatMap((file) => (edited.includes(file) ? [] : [{ text: file, detail: 'deleted' }]))], note: `${lost}${deleted}`.trim(), confirm: 'Resolve' };
  },
  changedOnDisk(file: string): ConfirmPlan {
    return { title: 'The file changed on the disk', items: [{ text: file }], note: 'Another program wrote this file after the conflict resolver opened it. Your result replaces that text.', confirm: 'Replace' };
  },
  stillMarked(files: readonly string[]): ConfirmPlan {
    return { title: files.length === 1 ? 'Mark a file with conflict marks as resolved?' : `Mark ${files.length} files with conflict marks as resolved?`, items: files.map((file) => ({ text: file })), note: 'The marks <<<<<<< and >>>>>>> are still in the text, and they go into the commit.', confirm: 'Mark as resolved', plain: true };
  },
  resetConflict(file: string): ConfirmPlan {
    return { title: 'Reset to the conflict?', items: [{ text: file }], note: 'Your resolution of this file is lost.', confirm: 'Reset' };
  },
  allowCommand(name: string, command: string): ConfirmPlan {
    return { title: 'Run a shared custom command?', items: [{ text: name }, { text: command }], note: 'This repository shares the command in .fork/custom-commands.json. It runs on your PC.', confirm: 'Allow and run', plain: true };
  },
  removeCommand(name: string): ConfirmPlan {
    return { title: 'Remove the custom command?', items: [{ text: name }], confirm: 'Remove' };
  },
  removeWorkspace(name: string, repos: number): ConfirmPlan {
    return { title: `Remove the workspace ${name}?`, items: [{ text: name, detail: plural(repos, 'Repo') }], note: 'The Repos stay open.', confirm: 'Remove' };
  },
};
