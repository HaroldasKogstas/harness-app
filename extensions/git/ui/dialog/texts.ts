import type { GitOperationView } from '@harness/extension-api';

export const waitTexts = {
  conflicts: 'Checking for conflicts…',
  answer: 'git waits for your answer',
  waitsFor: (operation: string) => `Waits for: ${operation}`,
  running: (title: string) => `${title}…`,
  history: (file: string) => `Reading the history of ${file}…`,
  connection: 'Testing the connection…',
  patch: 'Checking the patch…',
  plan: 'Reading the commits…',
  losses: 'Looking for the changes that go…',
  lfs: 'Reading the Git LFS files…',
  locks: 'Reading the Git LFS locks…',
  scan: 'Looking for repositories…',
  github: 'Reading GitHub…',
  stats: 'Counting the commits…',
  claude: 'Claude writes the message…',
  tool: 'The external tool runs…',
};

const failureTexts: Record<NonNullable<GitOperationView['failure']>, string> = {
  locked: 'Another git process works in this Repo. Try again.',
  conflict: 'Git stopped on a conflict. Resolve the conflicts, then continue or abort.',
  auth: 'Git could not sign in to the remote. Sign in with Git Credential Manager or load your ssh key, then try again.',
  rejected: 'The remote has commits that you do not have. Pull first, then push again.',
  moved: 'The Repo changed. Check and run it again.',
  timeout: 'Git ran longer than its time limit, and the Harness stopped it.',
  other: '',
};

const blocked = /local changes .*would be overwritten|commit (?:your changes )?or stash them|not uptodate\. Cannot merge/i;

const unresolved = /needs merge|resolve your current index first|you have unmerged files|is unmerged/i;

export const inTheWay = ({ output }: Pick<GitOperationView, 'output'>): boolean => blocked.test(output) && !unresolved.test(output);

const refused = /\[remote rejected\]|hook declined/i;

const behind = /\[rejected\]|fetch first|non-fast-forward|updates were rejected/i;

export const canPullFirst = ({ failure, output }: Pick<GitOperationView, 'failure' | 'output'>): boolean => failure === 'rejected' && behind.test(output) && !refused.test(output) && !/stale info/i.test(output);

export function refusedBranch(output: string): string | null {
  const names = [...output.matchAll(/^ ! \[rejected\][ \t]+(\S+)[ \t]+->/gm)].map((match) => match[1] ?? '');
  return names.length === 1 ? (names[0] ?? null) : null;
}

function reasonOf(output: string): string {
  const lines = [...output.matchAll(/^remote:[ \t]*(?:error:[ \t]*)?(.*?)[ \t]*\r?$/gm)].map((match) => match[1] ?? '').filter((text) => /[a-z]{3}/i.test(text) && !/^(?:resolving deltas|counting objects|compressing objects|processing|enumerating)/i.test(text));
  const text = lines.slice(0, 3).join(' ');
  return text === '' ? 'A rule or a hook of the remote refused the push. The output has its reason.' : `The remote refused the push: ${text}`;
}

const outputTexts: ReadonlyArray<[RegExp, string]> = [
  [unresolved, 'Some files still have a conflict. Resolve them first, then try again.'],
  [/stale info/i, 'The remote branch moved after your last fetch, so the force push stopped. Fetch, look at the new commits, then push again.'],
  [/untracked working tree files would be (?:overwritten|removed)/i, 'Untracked files with the same names are in the way. Move them or delete them, then try again.'],
  [blocked, 'Your local changes are in the way. Commit them or stash them, then try again.'],
  [/non-fast-forward[\s\S]*failed to push/i, failureTexts.rejected],
  [/not possible to fast-forward|non-fast-forward/i, 'A fast-forward is not possible, because both branches have commits of their own.'],
  [/unrelated histories/i, 'The two branches have no commit in common. "Allow unrelated histories" merges them anyway.'],
  [/failed to delete '[^']*': /i, 'git removed the worktree from the Repo, but its folder is still there, because a program works in it, for example a Terminal or a Session. Close that program, then delete the folder.'],
  [/already (?:checked out|used by worktree)/i, 'Another worktree has this branch checked out.'],
  [/already exists/i, 'The name or the folder is in use already. Take another one.'],
  [/tell me who you are|unable to auto-detect email/i, 'git does not know your name and your email. Set them in "Settings for This Repository" (the gear of the Git sidebar).'],
  [/^(?![\s\S]*RPC failed; HTTP)[\s\S]*(?:RPC failed|unexpected disconnect|hung up unexpectedly|early EOF)/i, 'The connection to the remote broke before the end. Check the network, then try again.'],
  [/could not resolve host|failed to connect|could not connect|connection (?:refused|timed out|reset)|unable to access|operation timed out/i, 'The remote did not answer. Check the network and the address of the remote.'],
  [/does not appear to be a git repository|repository .* not found|could not read from remote repository/i, 'The remote is not there, or you have no access to it. Check the address of the remote.'],
];

export function lineText(operation: GitOperationView): string {
  if (operation.state === 'waiting') return operation.waitsFor === null ? waitTexts.running(operation.title) : `${operation.title}: ${waitTexts.waitsFor(operation.waitsFor)}`;
  const progress = operation.progress;
  if (progress === null) return waitTexts.running(operation.title);
  return `${operation.title}: ${progress.phase}${progress.percent === null ? '' : ` ${progress.percent}%`}`;
}

export function leftBehind(output: string): { count: number; subject: string; sha: string } | null {
  const found = /you are leaving (\d+) commits? behind[^:]*:\s+[0-9a-f]{4,} (.*)[\s\S]*?git branch <new-branch-name> ([0-9a-f]{4,})/.exec(output);
  return found === null ? null : { count: Number(found[1]), subject: (found[2] ?? '').trim(), sha: found[3] ?? '' };
}

export const stashKept = ({ failure, output }: Pick<GitOperationView, 'failure' | 'output'>): boolean => failure === 'conflict' && output.includes('The stash entry is kept');

export function failureHint({ failure, output }: Pick<GitOperationView, 'failure' | 'output'>): string {
  const kind = failure ?? 'other';
  if (stashKept({ failure, output })) return 'Your changes came back with a conflict. Resolve it in Local Changes. The stash stays in the list until you delete it.';
  if (kind === 'auth' && /Authentication failed|Invalid username or password|HTTP Basic: Access denied/i.test(output)) return 'The remote refused the user name or the password. Check them, then try again.';
  if (kind === 'rejected' && refused.test(output)) return reasonOf(output);
  if (kind === 'rejected' && !behind.test(output)) return /src refspec/i.test(output) ? '' : 'The pre-push hook of this Repo stopped the push. The output has its reason.';
  const found = kind === 'rejected' || kind === 'other' ? outputTexts.find(([pattern]) => pattern.test(output)) : undefined;
  return found?.[1] ?? failureTexts[kind];
}
