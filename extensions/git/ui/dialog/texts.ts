import type { GitOperationView } from '@harness/extension-api';

export const waitTexts = {
  conflicts: 'Checking for conflicts…',
  answer: 'git waits for your answer',
  waitsFor: (operation: string) => `Waits for: ${operation}`,
  running: (title: string) => `${title}...`,
  history: (file: string) => `Reading the history of ${file}...`,
  connection: 'Testing the connection…',
  patch: 'Checking the patch…',
  plan: 'Reading the commits…',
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

const outputTexts: ReadonlyArray<[RegExp, string]> = [
  [/\[remote rejected\]|hook declined/i, 'A rule or a hook of the remote refused the push. The output has its reason.'],
  [/stale info/i, 'The remote branch moved after your last fetch, so the force push stopped. Fetch, look at the new commits, then push again.'],
  [/untracked working tree files would be (?:overwritten|removed)/i, 'Untracked files with the same names are in the way. Move them or delete them, then try again.'],
  [/local changes .*would be overwritten|commit your changes or stash them/i, 'Your local changes are in the way. Commit them or stash them, then try again.'],
  [/non-fast-forward[\s\S]*failed to push/i, failureTexts.rejected],
  [/not possible to fast-forward|non-fast-forward/i, 'A fast-forward is not possible, because both branches have commits of their own.'],
  [/unrelated histories/i, 'The two branches have no commit in common. "Allow unrelated histories" merges them anyway.'],
  [/already (?:checked out|used by worktree)/i, 'Another worktree has this branch checked out.'],
  [/already exists/i, 'The name or the folder is in use already. Take another one.'],
  [/tell me who you are|unable to auto-detect email/i, 'git does not know your name and your email. Set them in "Settings for This Repository" (the gear of the Git sidebar).'],
  [/could not resolve host|failed to connect|could not connect|connection (?:refused|timed out|reset)|unable to access|operation timed out/i, 'The remote did not answer. Check the network and the address of the remote.'],
  [/does not appear to be a git repository|repository .* not found|could not read from remote repository/i, 'The remote is not there, or you have no access to it. Check the address of the remote.'],
];

export function failureHint({ failure, output }: Pick<GitOperationView, 'failure' | 'output'>): string {
  const kind = failure ?? 'other';
  if (kind === 'conflict' && output.includes('The stash entry is kept')) return 'Your changes came back with a conflict. Resolve it in Local Changes. The stash stays in the list until you delete it.';
  const found = kind === 'rejected' || kind === 'other' ? outputTexts.find(([pattern]) => pattern.test(output)) : undefined;
  return found?.[1] ?? failureTexts[kind];
}
