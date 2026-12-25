import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseJson, replaceFile } from './files.ts';
import { killChild } from './kill-tree.ts';
import { Settings, settingsFrom, type UpdateCheckPeriod } from './settings.ts';

const Version = z.object({ commit: z.string(), date: z.string(), number: z.string().optional() });

export type Version = z.infer<typeof Version>;

export const UpdateStep = z.enum(['fetch', 'packages', 'build', 'switch']);

export type UpdateStep = z.infer<typeof UpdateStep>;

export const UpdateChannel = z.object({ branch: z.string(), remote: z.string(), notes: z.string().optional() });

export type UpdateChannel = z.infer<typeof UpdateChannel>;

export const UpdateState = z.object({
  available: z.boolean(),
  running: z.boolean(),
  checkedAt: z.string().nullable(),
  last: z.object({ ok: z.boolean(), text: z.string(), time: z.string() }).nullable(),
  checking: z.boolean().optional(),
  channel: UpdateChannel.nullable().optional(),
  version: Version.nullable().optional(),
  newer: Version.extend({ count: z.number().int() }).nullable().optional(),
  ahead: z.boolean().optional(),
  error: z.string().nullable().optional(),
  step: UpdateStep.nullable().optional(),
  restartAt: z.string().nullable().optional(),
});

export type UpdateState = z.infer<typeof UpdateState>;

export const noUpdate: UpdateState = { available: false, running: false, checkedAt: null, last: null };

export const updateTickMs = 60_000;

export const retryMs = 60 * 60_000;

const periodMs: Record<Exclude<UpdateCheckPeriod, 'never'>, number> = { day: 24 * 60 * 60_000, week: 7 * 24 * 60 * 60_000, month: 30 * 24 * 60 * 60_000 };

const UpdateRule = Settings.pick({ updateCheck: true, updateCheckAtStart: true });

export type UpdateRule = z.infer<typeof UpdateRule>;

export function readUpdateRule(settingsFile: string): UpdateRule {
  try {
    const { updateCheck, updateCheckAtStart } = settingsFrom(parseJson(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>).settings;
    return { updateCheck, updateCheckAtStart };
  } catch {}
  return UpdateRule.parse({});
}

export function checkDue(rule: UpdateRule, state: Pick<UpdateState, 'checkedAt' | 'error'>, now: number, start: boolean): boolean {
  if (start && rule.updateCheckAtStart) return true;
  if (rule.updateCheck === 'never') return false;
  if (state.checkedAt == null) return true;
  return now - Date.parse(state.checkedAt) >= (state.error != null ? retryMs : periodMs[rule.updateCheck]);
}

export const stepLine = (step: UpdateStep): string => `Update step: ${step}`;

export const stepOf = (text: string): UpdateStep | null => {
  const found = [...text.matchAll(/^Update step: (\w+)\r?$/gm)].at(-1)?.[1];
  const step = UpdateStep.safeParse(found);
  return step.success ? step.data : null;
};

const updateFile = (dataDir: string): string => path.join(dataDir, 'builds', 'update.json');

export function readUpdate(dataDir: string): UpdateState {
  try {
    return UpdateState.parse(JSON.parse(fs.readFileSync(updateFile(dataDir), 'utf8')));
  } catch {
    return noUpdate;
  }
}

export function writeUpdate(dataDir: string, state: UpdateState): void {
  const file = updateFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(state));
  replaceFile(next, file);
}

export function git(repo: string, args: string[], limitMs = 5 * 60_000): Promise<{ ok: boolean; output: string }> {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  return new Promise((resolve) => {
    let late = false;
    const child = execFile('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      clearTimeout(timer);
      resolve({ ok: error === null, output: late ? `git ${args[0] ?? ''} did not end in ${limitMs / 1000} s.` : `${stdout}${stderr}`.trim() || (error?.message ?? '') });
    });
    const timer = setTimeout(() => {
      late = true;
      killChild(child);
    }, limitMs);
  });
}

const plainRemote = (url: string): string => url.replace(/^([a-z+]+:\/\/)[^/@]*@/i, '$1');

const noAnswer = /could not resolve host|could not connect|failed to connect|connection (?:was reset|timed out)|operation timed out|did not end in/i;

export const remoteError = (output: string): string => (noAnswer.test(output) ? 'The server of the Harness repo did not answer. Check the network or the VPN, and then try again.' : `git could not reach the remote: ${output}`);

async function fetchChannel(checkout: string): Promise<{ ok: true; channel: UpdateChannel; target: string } | { ok: false; text: string }> {
  const listed = await git(checkout, ['ls-remote', 'origin', 'refs/heads/release']);
  if (!listed.ok) return { ok: false, text: remoteError(listed.output) };
  const release = listed.output !== '';
  if (!release) await git(checkout, ['update-ref', '-d', 'refs/remotes/origin/release']);
  const fetched = await git(checkout, ['fetch', '--quiet', 'origin', ...(release ? ['+refs/heads/release:refs/remotes/origin/release'] : [])]);
  if (!fetched.ok) return { ok: false, text: remoteError(fetched.output) };
  const remote = await git(checkout, ['remote', 'get-url', 'origin']);
  const branch = release ? 'release' : 'master';
  const repo = remote.ok ? githubRepo(remote.output) : null;
  return { ok: true, channel: { branch, remote: remote.ok ? plainRemote(remote.output) : 'origin', ...(repo === null ? {} : { notes: `https://github.com/${repo}/blob/${branch}/CHANGELOG.md` }) }, target: `origin/${branch}` };
}

export function githubRepo(remote: string): string | null {
  const found = /^(?:https?:\/\/(?:[^/@]*@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim());
  return found === null ? null : `${found[1]}/${found[2]}`;
}

export async function numberOf(checkout: string, commit: string): Promise<string | undefined> {
  const shown = await git(checkout, ['show', `${commit}:package.json`]);
  if (!shown.ok) return undefined;
  try {
    const version: unknown = (JSON.parse(shown.output) as { version?: unknown }).version;
    return typeof version === 'string' && version !== '' ? version : undefined;
  } catch {
    return undefined;
  }
}

async function versionOf(checkout: string, commit: string): Promise<Version | null> {
  const shown = await git(checkout, ['log', '-1', '--format=%H %cI', commit, '--']);
  const [full, date] = shown.output.split(' ');
  if (!shown.ok || full === undefined || date === undefined) return null;
  const number = await numberOf(checkout, full);
  return number === undefined ? { commit: full, date } : { commit: full, date, number };
}

const count = async (checkout: string, range: string): Promise<number> => {
  const counted = await git(checkout, ['rev-list', '--count', range]);
  return counted.ok ? Number(counted.output) : 0;
};

const leftText = async (checkout: string, branch: string): Promise<string> =>
  (await git(checkout, ['rev-parse', '--is-shallow-repository'])).output === 'true'
    ? `This copy does not have its full git history, so it cannot update. Clone the Harness again with git clone --branch release.`
    : `This copy has commits that the ${branch} branch does not have, so it cannot update. Remove them, or clone the Harness again.`;

export type UpdateCheck = Pick<UpdateState, 'available' | 'channel' | 'version' | 'newer' | 'ahead' | 'error'>;

export async function checkUpdate(checkout: string, commit: string): Promise<UpdateCheck> {
  const version = await versionOf(checkout, commit);
  const found = await fetchChannel(checkout);
  if (!found.ok) return { available: false, version, newer: null, ahead: false, error: found.text };
  const behind = await count(checkout, `${commit}..${found.target}`);
  const ahead = await count(checkout, `${found.target}..${commit}`);
  const left = found.channel.branch === 'release' && behind > 0 && ahead > 0;
  const newest = behind > 0 ? await versionOf(checkout, found.target) : null;
  return {
    available: behind > 0 && !left,
    channel: found.channel,
    version,
    newer: newest === null ? null : { ...newest, count: behind },
    ahead: behind === 0 && ahead > 0,
    error: left ? await leftText(checkout, found.channel.branch) : null,
  };
}

export const toolFiles = ['package-lock.json'];

export async function changedFiles(checkout: string): Promise<string[]> {
  const listed = await git(checkout, ['status', '--porcelain', '--no-renames', '--untracked-files=no']);
  return listed.output
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.replace(/^.{0,2} /, ''));
}

export const changedText = (checkout: string, files: readonly string[]): string =>
  `The update stopped, because ${files.length === 1 ? 'a file' : `${files.length} files`} in ${checkout} changed: ${files.join(', ')}. Undo the change with git checkout -- <file>, or move the file away. Then update again.`;

export async function updateTarget(checkout: string): Promise<{ ok: true; target: string } | { ok: false; text: string }> {
  const changed = (await changedFiles(checkout)).filter((file) => !toolFiles.includes(file));
  if (changed.length > 0) return { ok: false, text: changedText(checkout, changed) };
  const found = await fetchChannel(checkout);
  if (!found.ok) return found;
  if (found.channel.branch === 'master') {
    const branch = (await git(checkout, ['rev-parse', '--abbrev-ref', 'HEAD'])).output;
    if (branch !== 'master') return { ok: false, text: `The checkout ${checkout} is on ${branch}, not on master.` };
    if (!(await git(checkout, ['merge-base', '--is-ancestor', 'HEAD', 'origin/master'])).ok) return { ok: false, text: 'master has commits that origin/master does not have, so it cannot fast-forward.' };
    return { ok: true, target: found.target };
  }
  if ((await git(checkout, ['merge-base', '--is-ancestor', 'HEAD', found.target])).ok) return { ok: true, target: found.target };
  if ((await git(checkout, ['merge-base', '--is-ancestor', found.target, 'HEAD'])).ok) return { ok: false, text: 'This version is newer than the release, so there is nothing to update.' };
  return { ok: false, text: await leftText(checkout, 'release') };
}
