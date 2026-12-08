import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '@harness/protocol/config';
import { git, githubRepo, numberOf } from '@harness/protocol/update';

export const publicRef = 'refs/public/main';

export const previewRef = 'refs/public/preview';

export const releaseRef = 'refs/public/release';

export type PublicSettings = { remote: string; name: string; email: string; deny: string[] };

export type Hit = { file: string; line: number; what: string };

const keys: ReadonlyArray<[string, RegExp]> = [
  ['an Anthropic key', /sk-ant-[A-Za-z0-9_-]{16,}/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['an AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['a Google key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['a Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a web token', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./],
];

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const sha = /^[0-9a-f]{40}$/;

export function scanFile(file: string, text: string, deny: readonly string[], sessionIds: ReadonlySet<string>): Hit[] {
  const hits: Hit[] = [];
  const name = file.toLowerCase();
  const lower = text.toLowerCase();
  const lineOf = (at: number): number => text.slice(0, at).split('\n').length;
  for (const term of deny) {
    if (name.includes(term)) hits.push({ file, line: 0, what: `"${term}" in the file name` });
    const at = lower.indexOf(term);
    if (at !== -1) hits.push({ file, line: lineOf(at), what: `"${term}"` });
  }
  for (const [what, pattern] of keys) {
    const at = text.search(pattern);
    if (at !== -1) hits.push({ file, line: lineOf(at), what });
  }
  for (const match of lower.matchAll(uuid)) {
    if (sessionIds.has(match[0])) {
      hits.push({ file, line: lineOf(match.index), what: 'the ID of a real Session' });
      break;
    }
  }
  return hits;
}

export function sessionIdsOf(claudeFolder: string): Set<string> {
  const ids = new Set<string>();
  const projects = path.join(claudeFolder, 'projects');
  if (!fs.existsSync(projects)) return ids;
  for (const project of fs.readdirSync(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const name of fs.readdirSync(path.join(projects, project.name))) if (name.endsWith('.jsonl')) ids.add(name.slice(0, -'.jsonl'.length).toLowerCase());
  }
  return ids;
}

export async function makePublicCopy(checkout: string, settings: PublicSettings, sessionIds: ReadonlySet<string>, push: boolean, now: Date): Promise<{ ok: boolean; text: string }> {
  const deny = settings.deny.map((term) => term.trim().toLowerCase()).filter((term) => term !== '');
  if (deny.length === 0) return { ok: false, text: 'The deny list is empty, so the scan finds nothing. Add its terms to public.json.' };
  const branch = await git(checkout, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!branch.ok || branch.output !== 'master') return { ok: false, text: 'The public copy comes from master. Switch to master, then run the command again.' };
  const status = await git(checkout, ['status', '--porcelain', '--untracked-files=no']);
  if (!status.ok) return { ok: false, text: `git status failed:\n${status.output}` };
  if (status.output !== '') return { ok: false, text: 'A tracked file has changes. Commit or discard them, then run the command again.' };
  const listed = await git(checkout, ['ls-files', '-z']);
  if (!listed.ok) return { ok: false, text: `git ls-files failed:\n${listed.output}` };
  const files = listed.output.split('\0').filter((file) => file !== '');
  const hits = files.flatMap((file) => {
    const bytes = fs.readFileSync(path.join(checkout, file));
    return scanFile(file, bytes.subarray(0, 8000).includes(0) ? '' : bytes.toString('utf8'), deny, sessionIds);
  });
  if (hits.length > 0) {
    const shown = hits.slice(0, 40).map((hit) => `  ${hit.file}${hit.line === 0 ? '' : `:${hit.line}`}  ${hit.what}`);
    return { ok: false, text: [`The public copy is refused. Private data is in ${hits.length} ${hits.length === 1 ? 'place' : 'places'}:`, ...shown, ...(hits.length > 40 ? [`  and ${hits.length - 40} more`] : [])].join('\n') };
  }
  const tree = await git(checkout, ['rev-parse', 'HEAD^{tree}']);
  if (!tree.ok || !sha.test(tree.output)) return { ok: false, text: `git rev-parse failed:\n${tree.output}` };
  const last = await git(checkout, ['rev-parse', '-q', '--verify', publicRef]);
  const parent = last.ok && sha.test(last.output) ? last.output : null;
  if (parent !== null && (await git(checkout, ['rev-parse', `${parent}^{tree}`])).output === tree.output) return { ok: true, text: `No change since the pushed commit ${parent.slice(0, 8)}.` };
  const who = `${settings.name} <${settings.email}> ${Math.floor(now.getTime() / 1000)} +0000`;
  const file = path.join(os.tmpdir(), `harness-public-${process.pid}.txt`);
  fs.writeFileSync(file, [`tree ${tree.output}`, ...(parent === null ? [] : [`parent ${parent}`]), `author ${who}`, `committer ${who}`, '', await messageOf(checkout, now), ''].join('\n'));
  const made = await git(checkout, ['hash-object', '-t', 'commit', '-w', '--no-filters', file]);
  fs.rmSync(file, { force: true });
  if (!made.ok || !sha.test(made.output)) return { ok: false, text: `git hash-object failed:\n${made.output}` };
  const commit = made.output;
  const about = `commit ${commit.slice(0, 8)} with ${files.length} files`;
  if (!push) {
    const kept = await git(checkout, ['update-ref', previewRef, commit]);
    return kept.ok ? { ok: true, text: `Made the preview ${about} on ${previewRef}. Run with -- --push to push a commit to ${settings.remote}.` } : { ok: false, text: `git update-ref failed:\n${kept.output}` };
  }
  const pushed = await git(checkout, ['push', '-q', '--no-verify', settings.remote, `${commit}:refs/heads/main`]);
  if (!pushed.ok) return { ok: false, text: `The push of ${about} failed:\n${pushed.output}` };
  const moved = await git(checkout, ['update-ref', publicRef, commit]);
  await git(checkout, ['update-ref', '-d', previewRef]);
  return moved.ok ? { ok: true, text: `Pushed ${about} to ${settings.remote}.` } : { ok: false, text: `Pushed ${about}, but git update-ref failed:\n${moved.output}` };
}

const versionPattern = /^(\d+)\.(\d+)\.(\d+)$/;

export function compareVersions(a: string, b: string): number {
  const left = versionPattern.exec(a);
  const right = versionPattern.exec(b);
  if (left === null || right === null) return Number.NaN;
  for (let part = 1; part <= 3; part++) if (Number(left[part]) !== Number(right[part])) return Number(left[part]) - Number(right[part]);
  return 0;
}

export const newerVersion = (next: string | undefined, last: string | undefined): boolean => next !== undefined && versionPattern.test(next) && (last === undefined || !versionPattern.test(last) || compareVersions(next, last) > 0);

export function changelogSection(text: string, version: string): string | null {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('## ') && line.slice(3).trim().split(/\s/)[0] === version);
  if (start === -1) return null;
  const end = lines.findIndex((line, at) => at > start && line.startsWith('## '));
  const section = lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim();
  return section === '' ? null : section;
}

async function changelogOf(checkout: string, commit: string, version: string): Promise<string | null> {
  const shown = await git(checkout, ['show', `${commit}:CHANGELOG.md`]);
  return shown.ok ? changelogSection(shown.output, version) : null;
}

async function messageOf(checkout: string, now: Date): Promise<string> {
  const version = await numberOf(checkout, 'HEAD');
  if (version === undefined || !newerVersion(version, await numberOf(checkout, releaseRef))) return `Harness snapshot ${now.toISOString().slice(0, 10)}`;
  const section = await changelogOf(checkout, 'HEAD', version);
  return section === null ? `Harness ${version}` : `Harness ${version}\n\n${section}`;
}

const gh = (args: string[]): Promise<{ ok: boolean; output: string }> =>
  new Promise((resolve) => {
    execFile('gh', args, { encoding: 'utf8', windowsHide: true, timeout: 120_000 }, (error, stdout, stderr) => resolve({ ok: error === null, output: `${stdout}${stderr}`.trim() || (error?.message ?? '') }));
  });

export async function releasePublicCopy(checkout: string, remote: string): Promise<{ ok: boolean; text: string }> {
  const last = await git(checkout, ['rev-parse', '-q', '--verify', publicRef]);
  if (!last.ok || !sha.test(last.output)) return { ok: false, text: `No pushed snapshot exists on ${publicRef}, so release cannot move. Run npm run public -- --push first.` };
  const commit = last.output;
  const listed = await git(checkout, ['ls-remote', remote, 'refs/heads/release']);
  if (!listed.ok) return { ok: false, text: `git ls-remote failed:\n${listed.output}` };
  const old = listed.output.split(/\s/)[0] ?? '';
  const subject = (await git(checkout, ['log', '-1', '--format=%s', commit])).output;
  const about = `${commit.slice(0, 8)} (${subject})`;
  const version = await numberOf(checkout, commit);
  const raise = 'Raise version in package.json, add its section to CHANGELOG.md, merge into master, and run npm run public -- --push --release.';
  if (version === undefined || !versionPattern.test(version)) return { ok: false, text: `The snapshot ${about} has no version in package.json, so it cannot be a release. ${raise}` };
  if (old !== commit) {
    const before = old === '' ? undefined : await numberOf(checkout, old);
    if (!newerVersion(version, before)) return { ok: false, text: `The snapshot ${about} has version ${version}, and release already has ${before}. ${raise}` };
  }
  const notes = await changelogOf(checkout, commit, version);
  if (notes === null) return { ok: false, text: `CHANGELOG.md of the snapshot ${about} has no section "## ${version}". Add the section, merge into master, and run npm run public -- --push --release.` };
  const done: string[] = [];
  const failed = (text: string) => ({ ok: false, text: [...done, text].join('\n') });
  if (old === commit) done.push(`release is already at ${about}.`);
  else {
    if (old !== '' && !(await git(checkout, ['merge-base', '--is-ancestor', old, commit])).ok) return failed(`release is at ${old.slice(0, 8)}, which is not an older snapshot of ${about}. The release step never moves release backward or forces it.`);
    const pushed = await git(checkout, ['push', '-q', '--no-verify', remote, `${commit}:refs/heads/release`]);
    if (!pushed.ok) return failed(`The push of release failed:\n${pushed.output}`);
    done.push(old === '' ? `Made release at ${about}.` : `Moved release from ${old.slice(0, 8)} to ${about}.`);
  }
  const kept = await git(checkout, ['update-ref', releaseRef, commit]);
  if (!kept.ok) return failed(`git update-ref failed:\n${kept.output}`);
  const tag = `v${version}`;
  const tagged = await git(checkout, ['ls-remote', remote, `refs/tags/${tag}`]);
  if (!tagged.ok) return failed(`git ls-remote failed:\n${tagged.output}`);
  const at = tagged.output.split(/\s/)[0] ?? '';
  if (at === commit) done.push(`The tag ${tag} is already at ${commit.slice(0, 8)}.`);
  else if (at !== '') return failed(`The tag ${tag} of the public repo is at ${at.slice(0, 8)}, not at ${commit.slice(0, 8)}. The release step never moves a tag. Raise the version for a new release.`);
  else {
    const pushed = await git(checkout, ['push', '-q', '--no-verify', remote, `${commit}:refs/tags/${tag}`]);
    if (!pushed.ok) return failed(`The push of the tag ${tag} failed:\n${pushed.output}`);
    done.push(`Pushed the tag ${tag} at ${commit.slice(0, 8)}.`);
  }
  const repo = githubRepo(remote);
  if (repo === null) return { ok: true, text: [...done, `The remote is no GitHub address, so no GitHub Release was made.`].join('\n') };
  const link = `https://github.com/${repo}/releases/tag/${tag}`;
  if ((await gh(['release', 'view', tag, '--repo', repo, '--json', 'tagName'])).ok) return { ok: true, text: [...done, `The GitHub Release ${tag} is already there: ${link}`].join('\n') };
  const file = path.join(os.tmpdir(), `harness-release-${process.pid}.md`);
  fs.writeFileSync(file, `${notes}\n`);
  const made = await gh(['release', 'create', tag, '--repo', repo, '--title', `Harness ${version}`, '--notes-file', file, '--verify-tag']);
  fs.rmSync(file, { force: true });
  if (!made.ok) return failed(`gh release create failed:\n${made.output}`);
  return { ok: true, text: [...done, `Made the GitHub Release Harness ${version}: ${link}`].join('\n') };
}

export function readPublicSettings(file: string): PublicSettings | string {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return `${file} cannot be read. It holds remote, name, email, and deny.`;
  }
  const { remote, name, email, deny } = (value ?? {}) as Record<string, unknown>;
  if (typeof remote !== 'string' || typeof name !== 'string' || typeof email !== 'string' || !Array.isArray(deny) || !deny.every((term) => typeof term === 'string')) return `${file} must hold remote, name, and email as text, and deny as a list of text.`;
  return { remote, name, email, deny };
}

if (import.meta.main) {
  const config = loadConfig(process.env);
  const settings = readPublicSettings(path.join(config.dataDir, 'public.json'));
  const checkout = path.resolve(import.meta.dirname, '..');
  const push = process.argv.includes('--push');
  const release = process.argv.includes('--release');
  let result = typeof settings === 'string' ? { ok: false, text: settings } : release && !push ? { ok: true, text: '' } : await makePublicCopy(checkout, settings, sessionIdsOf(config.claudeFolder), push, new Date());
  if (result.ok && release && typeof settings !== 'string') {
    const moved = await releasePublicCopy(checkout, settings.remote);
    result = { ok: moved.ok, text: [result.text, moved.text].filter((text) => text !== '').join('\n') };
  }
  process.stdout.write(`${result.text}\n`);
  process.exit(result.ok ? 0 : 1);
}
