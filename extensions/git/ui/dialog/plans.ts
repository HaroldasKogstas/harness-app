import type { ConfirmPlan } from '../confirm.tsx';

type Commit = { sha: string; subject: string };

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const commitItems = (commits: readonly Commit[]) => commits.map((commit) => ({ text: commit.subject, detail: commit.sha.slice(0, 7) }));
const changedNote = (changed: number): string | undefined => (changed > 0 ? `It has ${plural(changed, 'changed file')}. They are lost.` : undefined);
const nouns = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert', am: 'patch series', bisect: 'bisect' } as const;

export const plans3 = {
  openWorktree(branch: string): ConfirmPlan {
    return { title: 'Do you want to open the worktree?', items: [], note: `Branch '${branch}' is checked out in another worktree.`, confirm: 'Open Worktree', safe: true };
  },
  resetHard(branch: string, files: number, commits: readonly Commit[], more: number): ConfirmPlan {
    return {
      title: `Reset ${branch} hard?`,
      items: [{ text: plural(files, 'changed file') }, ...commitItems(commits)],
      note: `The changes of the files are lost.${commits.length > 0 ? ` ${plural(commits.length + more, 'commit')} leave the branch${more > 0 ? `, and ${more} more are not listed` : ''}.` : ''}`,
      confirm: 'Reset hard',
    };
  },
  forcePush(branch: string, remote: string, removes: readonly Commit[]): ConfirmPlan {
    return { title: `Force push ${branch}?`, items: commitItems(removes), note: removes.length > 0 ? `The push removes these commits from ${remote}.` : `The push replaces the branch on ${remote}.`, confirm: 'Force push' };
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
  removeWorktree(folder: string, changed: number): ConfirmPlan {
    const note = changedNote(changed);
    return { title: 'Remove the worktree?', items: [{ text: folder }], ...(note === undefined ? {} : { note }), confirm: 'Remove' };
  },
  removeRemote(name: string, branches: number): ConfirmPlan {
    return { title: `Remove the remote ${name}?`, items: [{ text: name, detail: plural(branches, 'branch', 'branches') }], note: 'The remote branches of this remote go from this Repo.', confirm: 'Remove' };
  },
  abort(kind: keyof typeof nouns, done: number): ConfirmPlan {
    if (kind === 'merge') return { title: 'Abort the merge?', items: [], note: 'What you resolved and changed in this merge is lost. The changes from before the merge stay.', confirm: 'Abort' };
    return { title: `Abort the ${nouns[kind]}?`, items: done === 0 ? [] : [{ text: `${plural(done, 'step')} done` }], note: `The work of this ${nouns[kind]} is lost.`, confirm: 'Abort' };
  },
  skip(kind: keyof typeof nouns, commit: Commit | null): ConfirmPlan {
    return { title: kind === 'am' ? 'Skip this patch?' : 'Skip this commit?', items: commit === null ? [] : commitItems([commit]), note: `The ${nouns[kind]} goes on without it. Its changes and what you resolved in this step are lost.`, confirm: 'Skip' };
  },
  renameRemoteBranch(from: string, to: string): ConfirmPlan {
    return { title: 'Rename the remote branch?', items: [{ text: `${from} → ${to}` }], note: 'The page pushes the new name and deletes the old one on the remote. Other people lose the old name.', confirm: 'Rename' };
  },
  trustFolder(folder: string): ConfirmPlan {
    return { title: 'Trust this folder?', items: [{ text: folder }], note: 'Another Windows account owns this repository. The page adds the folder to safe.directory of your git config.', confirm: 'Trust' };
  },
  pushFirst(branch: string, remote: string): ConfirmPlan {
    return { title: 'Push the branch first?', items: [{ text: branch }], note: `The branch is not on ${remote}. A pull request needs it there.`, confirm: 'Push', safe: true };
  },
  checkoutDiscard(changed: number): ConfirmPlan {
    return { title: 'Discard the changes for the checkout?', items: [{ text: plural(changed, 'changed file') }], note: 'The changes are lost. Untracked files stay.', confirm: 'Discard and check out' };
  },
};

export const plans4 = {
  lfsPrune(items: readonly string[]): ConfirmPlan {
    return { title: 'Prune Git LFS files?', items: items.map((text) => ({ text })), note: 'These local copies of Git LFS files go. The remote keeps them.', confirm: 'Prune' };
  },
  lfsRemove(items: readonly string[]): ConfirmPlan {
    return { title: 'Remove Git LFS from this repository?', items: items.map((text) => ({ text })), note: 'The Git LFS hooks and filters go from this repository. The files stay.', confirm: 'Remove' };
  },
  submoduleDelete(folder: string, changed: number): ConfirmPlan {
    const note = changedNote(changed);
    return { title: 'Delete the submodule?', items: [{ text: folder }], ...(note === undefined ? {} : { note }), confirm: 'Delete' };
  },
  submoduleDiscard(folder: string, changed: number): ConfirmPlan {
    return { title: 'Discard the changes of the submodule?', items: [{ text: folder, detail: plural(changed, 'changed file') }], note: 'The changes are lost.', confirm: 'Discard' };
  },
  dropCommits(commits: readonly Commit[]): ConfirmPlan {
    return { title: commits.length === 1 ? 'Drop the commit?' : `Drop ${commits.length} commits?`, items: commitItems(commits), note: 'The branch loses the changes of these commits.', confirm: 'Drop' };
  },
  overwriteEdits(files: readonly string[], action: string): ConfirmPlan {
    return { title: files.length === 1 ? 'Drop your edits of this file?' : `Drop your edits of ${files.length} files?`, items: files.map((file) => ({ text: file })), note: 'You changed the text since git stopped at the conflict. Your changes are lost.', confirm: action };
  },
  changedOnDisk(file: string): ConfirmPlan {
    return { title: 'The file changed on the disk', items: [{ text: file }], note: 'Another program wrote this file after the conflict resolver opened it. Your result replaces that text.', confirm: 'Replace' };
  },
  stillMarked(files: readonly string[]): ConfirmPlan {
    return { title: files.length === 1 ? 'Mark a file with conflict marks as resolved?' : `Mark ${files.length} files with conflict marks as resolved?`, items: files.map((file) => ({ text: file })), note: 'The marks <<<<<<< and >>>>>>> are still in the text, and they go into the commit.', confirm: 'Mark as resolved' };
  },
  resetConflict(file: string): ConfirmPlan {
    return { title: 'Reset to the conflict?', items: [{ text: file }], note: 'Your resolution of this file is lost.', confirm: 'Reset' };
  },
  allowCommand(name: string, command: string): ConfirmPlan {
    return { title: 'Run a shared custom command?', items: [{ text: name }, { text: command }], note: 'This repository shares the command in .fork/custom-commands.json. It runs on your PC.', confirm: 'Allow and run' };
  },
  removeCommand(name: string): ConfirmPlan {
    return { title: 'Remove the custom command?', items: [{ text: name }], confirm: 'Remove' };
  },
  removeWorkspace(name: string, repos: number): ConfirmPlan {
    return { title: `Remove the workspace ${name}?`, items: [{ text: name, detail: plural(repos, 'Repo') }], note: 'The Repos stay open.', confirm: 'Remove' };
  },
};
