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

export const failureTexts: Record<NonNullable<GitOperationView['failure']>, string> = {
  locked: 'Another git process works in this Repo. Try again.',
  conflict: 'git stopped at a conflict. Resolve the files in Local Changes, then continue.',
  auth: 'git needs a sign-in. Run it again by hand, and sign in when git asks.',
  rejected: 'The remote refused the push. Pull first, or force push.',
  moved: 'The Repo changed. Check and run it again.',
  timeout: 'The operation took too long, and it stopped.',
  other: 'git failed.',
};
