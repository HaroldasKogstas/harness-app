import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type FixtureTag = string | { name: string; message: string };

export type RemoteOptions = { ahead?: number; behind?: number };

export type RepoOptions = {
  commits?: number;
  branches?: readonly string[];
  merges?: number;
  tags?: readonly FixtureTag[];
  stashes?: number;
  worktrees?: readonly string[];
  lfs?: { objects: boolean };
  remote?: boolean | RemoteOptions;
  conflicts?: readonly string[];
  big?: number;
};

export type FixtureRepo = {
  root: string;
  path: string;
  remote: string | null;
  worktrees: string[];
  lfsOid: string | null;
  git(...args: string[]): string;
  dispose(): void;
};

const start = Date.UTC(2026, 0, 1) / 1000;

export const lfsText = 'Harness LFS fixture content\n';

export function fixtureEnv(root: string): Record<string, string> {
  const config = path.join(root, 'gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  return { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
}

export function makeRepo(options: RepoOptions = {}): FixtureRepo {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-')));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const env = fixtureEnv(root);
  let tick = 0;
  const run = (cwd: string, args: string[], input?: string): string => {
    tick++;
    const date = `${start + tick * 60} +0000`;
    return execFileSync('git', args, { cwd, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, encoding: 'utf8', windowsHide: true, input, maxBuffer: 256 * 1024 * 1024 });
  };
  const git = (...args: string[]): string => run(repo, args);
  const commit = (file: string, text: string, message: string): void => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
    git('add', '--', file);
    git('commit', '-q', '-m', message);
  };

  git('init', '-q', '-b', 'main');
  commit('README.md', '# Fixture\n', 'First commit');
  for (let index = 1; index < (options.commits ?? 1); index++) commit(`files/file-${index}.txt`, `Line ${index}\n`, `Commit ${index}`);

  if (options.big !== undefined && options.big > 0) {
    const parts: string[] = [];
    for (let index = 0; index < options.big; index++) {
      const body = `Big ${index}\n`;
      const message = `Big commit ${index}`;
      parts.push(`commit refs/heads/main\nmark :${index + 1}\ncommitter Fixture Author <fixture@example.com> ${start + 86_400 + index} +0000\ndata ${Buffer.byteLength(message)}\n${message}\n${index === 0 ? 'from refs/heads/main^0\n' : ''}M 100644 inline big.txt\ndata ${Buffer.byteLength(body)}\n${body}\n`);
    }
    run(repo, ['fast-import', '--quiet', '--force'], parts.join(''));
    git('reset', '-q', '--hard', 'main');
  }

  for (let index = 0; index < (options.merges ?? 0); index++) {
    const topic = `topic-${index + 1}`;
    git('checkout', '-q', '-b', topic);
    commit(`topics/${topic}.txt`, `${topic}\n`, `Work on ${topic}`);
    git('checkout', '-q', 'main');
    commit(`trunk/after-${topic}.txt`, `${topic}\n`, `Main work beside ${topic}`);
    git('merge', '-q', '--no-ff', '-m', `Merge branch '${topic}'`, topic);
  }

  for (const branch of options.branches ?? []) {
    git('checkout', '-q', '-b', branch);
    commit(`branches/${branch.replaceAll('/', '-')}.txt`, `${branch}\n`, `Work on ${branch}`);
    git('checkout', '-q', 'main');
  }

  for (const branch of options.conflicts ?? []) {
    const file = `conflicts/${branch.replaceAll('/', '-')}.txt`;
    commit(file, 'base\n', `Base of ${branch}`);
    git('checkout', '-q', '-b', branch);
    commit(file, `${branch}\n`, `Change on ${branch}`);
    git('checkout', '-q', 'main');
    commit(file, 'main\n', `Change on main beside ${branch}`);
  }

  for (const tag of options.tags ?? []) {
    if (typeof tag === 'string') git('tag', tag);
    else git('tag', '-a', tag.name, '-m', tag.message);
  }

  let lfsOid: string | null = null;
  if (options.lfs !== undefined) {
    lfsOid = createHash('sha256').update(lfsText).digest('hex');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${lfsOid}\nsize ${Buffer.byteLength(lfsText)}\n`;
    fs.writeFileSync(path.join(repo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n');
    fs.writeFileSync(path.join(repo, 'asset.bin'), pointer);
    run(repo, ['-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false', 'add', '.gitattributes', 'asset.bin']);
    run(repo, ['-c', 'filter.lfs.process=', '-c', 'filter.lfs.clean=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false', 'commit', '-q', '-m', 'Add an LFS file']);
    if (options.lfs.objects) {
      const folder = path.join(repo, '.git', 'lfs', 'objects', lfsOid.slice(0, 2), lfsOid.slice(2, 4));
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, lfsOid), lfsText);
    }
  }

  let remote: string | null = null;
  if (options.remote !== undefined && options.remote !== false) {
    const shape: RemoteOptions = options.remote === true ? {} : options.remote;
    remote = path.join(root, 'remote.git');
    run(root, ['init', '-q', '--bare', '-b', 'main', remote]);
    git('remote', 'add', 'origin', remote);
    git('push', '-q', '-u', 'origin', '--all');
    if ((options.tags ?? []).length > 0) git('push', '-q', 'origin', '--tags');
    if ((shape.behind ?? 0) > 0) {
      const other = path.join(root, 'other');
      run(root, ['clone', '-q', remote, other]);
      for (let index = 1; index <= (shape.behind ?? 0); index++) {
        fs.mkdirSync(path.join(other, 'remote'), { recursive: true });
        fs.writeFileSync(path.join(other, 'remote', `remote-${index}.txt`), `Remote ${index}\n`);
        run(other, ['add', '--', `remote/remote-${index}.txt`]);
        run(other, ['commit', '-q', '-m', `Remote commit ${index}`]);
      }
      run(other, ['push', '-q', 'origin', 'main']);
      git('fetch', '-q', 'origin');
    }
    for (let index = 1; index <= (shape.ahead ?? 0); index++) commit(`local/local-${index}.txt`, `Local ${index}\n`, `Local commit ${index}`);
  }

  for (let index = 0; index < (options.stashes ?? 0); index++) {
    fs.appendFileSync(path.join(repo, 'README.md'), `Stash change ${index + 1}\n`);
    git('stash', 'push', '-q', '-m', `Stash ${index + 1}`);
  }

  const worktrees = (options.worktrees ?? []).map((name) => {
    const folder = path.join(root, `repo-${name}`);
    git('worktree', 'add', '-q', '-b', name, folder);
    return folder;
  });

  return {
    root,
    path: repo,
    remote,
    worktrees,
    lfsOid,
    git,
    dispose: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
  };
}
