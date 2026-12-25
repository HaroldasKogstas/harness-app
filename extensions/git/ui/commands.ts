import type { CommandInput, CommandKeys } from '@harness/extension-api';

export type CommandCode = { run(input: CommandInput): unknown; when?(): boolean };

export type GitCommand = { name: string; title: string; keys?: CommandKeys | readonly CommandKeys[]; slash?: string; sessionMenu?: boolean };

const codes = new Map<string, CommandCode[]>();

export function registerCommand(name: string, code: CommandCode): () => void {
  codes.set(name, [code, ...(codes.get(name) ?? [])]);
  return () => codes.set(name, (codes.get(name) ?? []).filter((item) => item !== code));
}

const activeCode = (name: string): CommandCode | undefined => (codes.get(name) ?? []).find((code) => code.when?.() ?? true);

export const commandApplies = (name: string): boolean => activeCode(name) !== undefined;

const dialogKeys = /^(?:rebase-.*|next-change|previous-change|find|copy)$/;

export function keyApplies(name: string): boolean {
  const dialog = document.activeElement?.closest('[role="dialog"]') ?? null;
  const reaches = dialog === null || (dialog.matches('[aria-modal="true"]') ? dialogKeys.test(name) : !name.startsWith('commit'));
  return reaches && commandApplies(name);
}

export async function runRegistered(name: string, input: CommandInput = {}): Promise<void> {
  await activeCode(name)?.run(input);
}

const page = (keys: CommandKeys['keys']): CommandKeys => ({ keys, context: 'Git page' });

const alone = (keys: CommandKeys['keys']): CommandKeys => ({ keys, context: 'Git page', alone: true });

export const s1Commands: readonly GitCommand[] = [
  { name: 'open', title: 'Open the Git page at the Repo of the active Session', slash: 'git', keys: { keys: ['Ctrl+Shift+`'], context: 'Whole window', terminal: 'kept' } },
  { name: 'local-changes', title: 'Open the Git page in the Local Changes view. On the Git page: focus the commit subject.', keys: { keys: ['Alt+3'], context: 'Whole window' } },
  { name: 'open-session', title: 'Open in Git', sessionMenu: true },
  { name: 'open-folder', title: 'Open the Git page at a folder' },
  { name: 'quick-launch', title: 'Quick Launch', keys: page(['Ctrl+P']) },
  { name: 'changes-view', title: 'The Local Changes view; a second press focuses the commit subject', keys: alone(['Ctrl+1']) },
  { name: 'all-commits', title: 'The All Commits view, then the HEAD commit', keys: [page(['Ctrl+0']), alone(['Ctrl+2'])] },
  { name: 'next-repo', title: 'Next Repo tab', keys: [page(['Ctrl+PageDown']), alone(['Ctrl+Tab'])] },
  { name: 'previous-repo', title: 'Previous Repo tab', keys: [page(['Ctrl+PageUp']), alone(['Ctrl+Shift+Tab'])] },
  { name: 'new-repo-tab', title: 'A new Repo tab: the open page', keys: alone(['Ctrl+T']) },
  { name: 'close-repo', title: 'Close the Repo tab', keys: alone(['Ctrl+W']) },
  { name: 'reopen-repo', title: 'Reopen the closed Repo tab', keys: alone(['Ctrl+Shift+T']) },
  { name: 'git-settings', title: 'The Git section of the Settings page', keys: alone(['Ctrl+,']) },
  { name: 'open-item', title: 'Open the selected file in the editor; with no file list in focus, open a Repo or a folder', keys: page(['Ctrl+O']) },
  { name: 'refresh', title: 'Read the Repo now', keys: page(['F5']) },
  { name: 'find', title: 'Search or filter the part that has the focus', keys: page(['Ctrl+F']) },
  { name: 'next-hit', title: 'Next hit, while the search bar is open. Enter in a list of Local Changes: stage or unstage the selected files.', keys: page(['F3', 'Enter']) },
  { name: 'previous-hit', title: 'Previous hit, while the search bar is open', keys: page(['Shift+F3', 'Shift+Enter']) },
  { name: 'copy', title: 'Copy the commit ID, or the path of the selected file', keys: page(['Ctrl+C']) },
  { name: 'copy-info', title: 'Copy the commit info', keys: page(['Ctrl+Shift+C']) },
  { name: 'large-view', title: 'Open or close the Large view', keys: page(['Space']) },
  { name: 'next-change', title: 'Next change in the diff', keys: page(['F7', 'Ctrl+Down']) },
  { name: 'previous-change', title: 'Previous change in the diff', keys: page(['Shift+F7', 'Ctrl+Up']) },
  { name: 'filter-branch', title: 'Filter the commit list by the current branch', keys: page(['Ctrl+Shift+A']) },
  { name: 'collapse', title: 'Collapse the selected folder', keys: page(['Left']) },
  { name: 'expand', title: 'Open the selected folder', keys: page(['Right']) },
  { name: 'explorer', title: 'Show the Repo folder in Explorer', keys: page(['Ctrl+Alt+O']) },
  { name: 'console', title: 'Console: a Terminal Tab in the Repo folder', keys: page(['Ctrl+Alt+T']) },
  { name: 'menu', title: 'Open the menu of the selected row', keys: page(['Shift+F10', 'Menu']) },
  { name: 'next-region', title: 'Move the focus to the next region: the Git sidebar, the main view, or the Details pane', keys: page(['Tab']) },
  { name: 'previous-region', title: 'Move the focus to the previous region', keys: page(['Shift+Tab']) },
];

export const s2Commands: readonly GitCommand[] = [
  { name: 'commit', title: 'Commit', keys: page(['Ctrl+Enter']) },
  { name: 'stage', title: 'Stage or unstage the selected files, hunk, or lines', keys: page(['Ctrl+Shift+S']) },
  { name: 'stage-all', title: 'Stage all or unstage all', keys: page(['Ctrl+Alt+Shift+S']) },
  { name: 'discard', title: 'Discard the selected files, hunk, or lines', keys: page(['Backspace', 'Ctrl+Alt+Z']) },
  { name: 'stash-save', title: 'Save stash', keys: page(['Ctrl+Shift+H']) },
  { name: 'rename', title: 'Rename the selected branch or stash', keys: page(['F2']) },
  { name: 'delete', title: 'Delete the selected branches, tags, or stashes', keys: page(['Delete']) },
];

export const s3Commands: readonly GitCommand[] = [
  { name: 'commit-push', title: 'Commit and push', keys: page(['Ctrl+Shift+Enter', 'Ctrl+Alt+Enter']) },
  { name: 'new-branch', title: 'New branch', keys: page(['Ctrl+Shift+B']) },
  { name: 'new-tag', title: 'New tag', keys: page(['Ctrl+Shift+G']) },
  { name: 'quick-checkout', title: 'Quick checkout: Quick Launch with only branches', keys: page(['Ctrl+B']) },
  { name: 'fetch', title: 'Fetch…', keys: alone(['Ctrl+Shift+F']) },
  { name: 'quick-fetch', title: 'Quick Fetch: fetch with the saved settings', keys: page(['Ctrl+Alt+Shift+F']) },
  { name: 'pull', title: 'Pull…', keys: page(['Ctrl+Shift+L']) },
  { name: 'quick-pull', title: 'Quick Pull: pull with the saved settings', keys: page(['Ctrl+Alt+Shift+L']) },
  { name: 'push', title: 'Push…', keys: page(['Ctrl+Shift+P']) },
  { name: 'quick-push', title: 'Quick Push: push the current branch with the saved settings', keys: page(['Ctrl+Alt+Shift+P']) },
  { name: 'clone', title: 'Clone a repository…', keys: page(['Ctrl+N']) },
  { name: 'init', title: 'Initialize a repository…', keys: page(['Ctrl+Shift+N']) },
  { name: 'paste-patch', title: 'Apply the patch of the clipboard, with the focus in no field', keys: page(['Ctrl+V']) },
  { name: 'apply-patch', title: 'Apply patch…' },
  { name: 'new-worktree', title: 'New worktree…' },
  { name: 'create-pull-request', title: 'Create a pull request for the current branch' },
  { name: 'add-remote', title: 'Add a remote…' },
  { name: 'stale-branches', title: 'Select stale local branches' },
  { name: 'continue', title: 'Continue the merge, rebase, cherry-pick, revert, or patch series' },
  { name: 'abort', title: 'Abort the merge, rebase, cherry-pick, revert, or patch series' },
];

export const s4Commands: readonly GitCommand[] = [
  { name: 'diff-tool', title: 'Open the selected file in the external diff tool', keys: page(['Ctrl+D']) },
  { name: 'go-to-line', title: 'Go to line, in Blame', keys: page(['Ctrl+G']) },
  { name: 'rebase-pick', title: 'Interactive rebase: Pick the selected rows', keys: page(['P']) },
  { name: 'rebase-reword', title: 'Interactive rebase: Reword the selected rows', keys: page(['R']) },
  { name: 'rebase-edit', title: 'Interactive rebase: Edit the selected rows', keys: page(['E']) },
  { name: 'rebase-squash', title: 'Interactive rebase: Squash the selected rows', keys: page(['S']) },
  { name: 'rebase-fixup', title: 'Interactive rebase: Fixup the selected rows', keys: page(['F']) },
  { name: 'rebase-drop', title: 'Interactive rebase: Drop the selected rows', keys: page(['D']) },
  { name: 'rebase-move-up', title: 'Interactive rebase: Move the selected rows up', keys: page(['Alt+Up']) },
  { name: 'rebase-move-down', title: 'Interactive rebase: Move the selected rows down', keys: page(['Alt+Down']) },
  { name: 'interactive-rebase', title: 'Interactive rebase of the current branch…' },
  { name: 'file-history', title: 'File history of the selected file' },
  { name: 'blame', title: 'Blame of the selected file' },
  { name: 'switch-workspace', title: 'Switch workspace…' },
  { name: 'next-workspace', title: 'Next workspace' },
  { name: 'workspaces', title: 'Configure workspaces…' },
  { name: 'repository-manager', title: 'Repository manager…' },
  { name: 'repository-settings', title: 'Repository settings…' },
  { name: 'statistics', title: 'Repository statistics…' },
  { name: 'gitignore-template', title: 'Add a .gitignore template…' },
  { name: 'lfs-status', title: 'Git LFS status…' },
  { name: 'lfs-locks', title: 'Git LFS locks…' },
  { name: 'lfs-fetch', title: 'Git LFS fetch' },
  { name: 'lfs-pull', title: 'Git LFS pull' },
  { name: 'add-submodule', title: 'Add a submodule…' },
  { name: 'update-submodules', title: 'Update all submodules' },
  { name: 'custom-commands', title: 'Custom commands…' },
  { name: 'git-flow', title: 'Git flow…' },
  { name: 'lean-branching', title: 'Lean branching…' },
  { name: 'bisect-end', title: 'End bisect' },
];
