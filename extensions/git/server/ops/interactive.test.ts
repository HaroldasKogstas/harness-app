import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { backupName, parsePlan, writeTodo } from './interactive.ts';

const a = 'a'.repeat(40);
const b = 'b'.repeat(40);
const c = 'c'.repeat(40);
const d = 'd'.repeat(40);
const e = 'e'.repeat(40);

test('a plan of picks writes one line for each commit, in order', () => {
  const plan = writeTodo([
    { sha: b, action: 'pick', message: null },
    { sha: a, action: 'pick', message: null },
  ]);
  expect(plan).toEqual({ todo: `pick ${b}\npick ${a}\n`, bySha: {} });
});

test('drops go first, and a reword plans its message', () => {
  const plan = writeTodo([
    { sha: a, action: 'reword', message: 'New subject' },
    { sha: b, action: 'drop', message: null },
    { sha: c, action: 'pick', message: null },
  ]);
  expect(plan.todo).toBe(`drop ${b}\nreword ${a}\npick ${c}\n`);
  expect(plan.bySha).toEqual({ [a]: 'New subject' });
});

test('a squash chain plans one message for its last commit, and a reword head becomes a pick', () => {
  const plan = writeTodo([
    { sha: a, action: 'reword', message: 'Joined' },
    { sha: b, action: 'fixup', message: null },
    { sha: c, action: 'squash', message: null },
    { sha: d, action: 'reword', message: 'Alone' },
    { sha: e, action: 'fixup', message: null },
  ]);
  expect(plan.todo).toBe(`pick ${a}\nfixup ${b}\nsquash ${c}\nreword ${d}\nfixup ${e}\n`);
  expect(plan.bySha).toEqual({ [c]: 'Joined', [d]: 'Alone' });
});

test('a chain of fixups needs no message', () => {
  const plan = writeTodo([
    { sha: a, action: 'pick', message: null },
    { sha: b, action: 'fixup', message: null },
  ]);
  expect(plan.bySha).toEqual({});
});

test('an edit step stays in the plan, and the squash after it plans its message', () => {
  const plan = writeTodo([
    { sha: a, action: 'reword', message: 'One' },
    { sha: b, action: 'edit', message: 'ignored' },
    { sha: c, action: 'squash', message: null },
    { sha: d, action: 'reword', message: 'Two' },
    { sha: e, action: 'edit', message: null },
  ]);
  expect(plan.todo).toBe(`reword ${a}\nedit ${b}\nsquash ${c}\nreword ${d}\nedit ${e}\n`);
  expect(plan.bySha).toEqual({ [a]: 'One', [c]: 'ignored', [d]: 'Two' });
});

test('a branch moves after the chain of its commit, and a branch of a dropped commit stays in its place', () => {
  const refs = new Map([
    [a, ['refs/heads/first']],
    [b, ['refs/heads/fixed', 'refs/heads/also']],
    [c, ['refs/heads/gone']],
  ]);
  const plan = writeTodo(
    [
      { sha: c, action: 'drop', message: null },
      { sha: a, action: 'pick', message: null },
      { sha: b, action: 'fixup', message: null },
      { sha: d, action: 'pick', message: null },
    ],
    refs,
  );
  expect(plan.todo).toBe(`drop ${c}\nupdate-ref refs/heads/gone\npick ${a}\nfixup ${b}\nupdate-ref refs/heads/first\nupdate-ref refs/heads/fixed\nupdate-ref refs/heads/also\npick ${d}\n`);
});

test('a plan refuses a squash with no commit before it, a missing message, and a commit two times', () => {
  expect(() => writeTodo([])).toThrow('no commits');
  expect(() => writeTodo([{ sha: a, action: 'drop', message: null }, { sha: b, action: 'squash', message: null }])).toThrow('no commit before it');
  expect(() => writeTodo([{ sha: a, action: 'pick', message: null }, { sha: b, action: 'squash', message: null }])).toThrow('needs its new message');
  expect(() => writeTodo([{ sha: a, action: 'reword', message: null }])).toThrow('needs its new message');
  expect(() => writeTodo([{ sha: a, action: 'pick', message: null }, { sha: a, action: 'drop', message: null }])).toThrow('two times');
});

test('the plan reader splits the records of git log', () => {
  const output = `${a}\0Ann\x001700000000\0Subject one\0Body\nmore\n\x1e\n${b}\0Bo\x001700000060\0Subject two\0\x1e\n`;
  expect(parsePlan(output)).toEqual([
    { sha: a, author: 'Ann', time: 1700000000000, subject: 'Subject one', body: 'Body\nmore', pushed: false },
    { sha: b, author: 'Bo', time: 1700000060000, subject: 'Subject two', body: '', pushed: false },
  ]);
});

test('the backup branch has the branch name and the local time', () => {
  expect(backupName('main', new Date(2026, 10, 14, 9, 5, 7))).toBe('backup/main-20261114-090507');
  expect(backupName(null, new Date(2026, 0, 2, 3, 4, 5))).toBe('backup/HEAD-20260102-030405');
});

type FixtureRepo = { root: string; path: string; env: Record<string, string>; git(...args: string[]): string };

let fixture: FixtureRepo | null = null;

afterEach(() => {
  if (fixture !== null) fs.rmSync(fixture.root, { recursive: true, force: true });
  fixture = null;
});

function makeRepo({ commits }: { commits: number }): FixtureRepo {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rebase-')));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture Author\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true });
  git('init', '-q', '-b', 'main');
  for (let index = 0; index < commits; index++) {
    const file = index === 0 ? 'README.md' : `files/file-${index}.txt`;
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), `Line ${index}\n`);
    git('add', '--', file);
    git('commit', '-q', '-m', index === 0 ? 'First commit' : `Commit ${index}`);
  }
  return { root, path: repo, env, git };
}

const helperFile = path.join(import.meta.dirname, '..', '..', '..', '..', 'server', 'src', 'git', 'helper.ts');

const editor = `import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { plannedMessage } = await import(pathToFileURL(process.env.HELPER_FILE).href);
const [mode, file] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(process.env.PLAN_FILE, 'utf8'));
if (mode === 'todo') fs.writeFileSync(file, plan.todo);
else {
  const done = fs.existsSync(process.env.DONE_FILE) ? fs.readFileSync(process.env.DONE_FILE, 'utf8') : '';
  const planned = plannedMessage(done, plan.bySha);
  fs.appendFileSync(process.env.PLAN_FILE + '.used', planned === null ? 'kept\\n' : 'planned\\n');
  if (planned !== null) fs.writeFileSync(file, planned);
}
`;

function rebaser(repo: FixtureRepo) {
  const script = path.join(repo.root, 'editor.mjs');
  const planFile = path.join(repo.root, 'plan.json');
  fs.writeFileSync(script, editor);
  const call = (mode: string): string => `"${process.execPath.replaceAll('\\', '/')}" "${script.replaceAll('\\', '/')}" ${mode}`;
  const env = { ...repo.env, GIT_SEQUENCE_EDITOR: call('todo'), GIT_EDITOR: call('message'), PLAN_FILE: planFile, HELPER_FILE: helperFile, DONE_FILE: path.join(repo.path, '.git', 'rebase-merge', 'done') };
  return (args: string[], plan: { todo: string; bySha: Record<string, string> }): { ok: boolean; answers: string[] } => {
    fs.writeFileSync(planFile, JSON.stringify(plan));
    fs.rmSync(`${planFile}.used`, { force: true });
    let ok = true;
    try {
      execFileSync('git', args, { cwd: repo.path, env, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    } catch {
      ok = false;
    }
    return { ok, answers: fs.existsSync(`${planFile}.used`) ? fs.readFileSync(`${planFile}.used`, 'utf8').trim().split('\n') : [] };
  };
}

const shaOf = (repo: FixtureRepo, subject: string): string => repo.git('log', '--format=%H', `--grep=^${subject}$`, 'main').trim();
const subjects = (repo: FixtureRepo, ref = 'main'): string[] => repo.git('log', '--reverse', '--format=%s', ref).trim().split('\n');

test('git runs a plan with each action and a new order, and the planned messages are the only answers to its editor', () => {
  fixture = makeRepo({ commits: 8 });
  const repo = fixture;
  const sha = (index: number): string => shaOf(repo, `Commit ${index}`);
  repo.git('branch', 'side', sha(4));
  const plan = writeTodo(
    [
      { sha: sha(3), action: 'reword', message: 'Reworded three\n\nBody line\n' },
      { sha: sha(2), action: 'pick', message: 'Joined two and four\n' },
      { sha: sha(4), action: 'squash', message: null },
      { sha: sha(5), action: 'drop', message: null },
      { sha: sha(6), action: 'reword', message: 'Six reworded\n' },
      { sha: sha(7), action: 'fixup', message: null },
    ],
    new Map([[sha(4), ['refs/heads/side']]]),
  );
  const run = rebaser(repo);
  expect(run(['rebase', '--interactive', '--update-refs', sha(1)], plan)).toEqual({ ok: true, answers: ['planned', 'planned', 'planned'] });
  expect(subjects(repo)).toEqual(['First commit', 'Commit 1', 'Reworded three', 'Joined two and four', 'Six reworded']);
  expect(repo.git('log', '-1', '--format=%b', 'HEAD~2').trim()).toBe('Body line');
  expect(repo.git('ls-tree', '--name-only', 'HEAD', 'files/').trim().split('\n')).toEqual(['files/file-1.txt', 'files/file-2.txt', 'files/file-3.txt', 'files/file-4.txt', 'files/file-6.txt', 'files/file-7.txt']);
  expect(subjects(repo, 'side').at(-1)).toBe('Joined two and four');
});

test('an edit step stops, and the continue keeps the message of the amend and uses the planned messages after it', () => {
  fixture = makeRepo({ commits: 4 });
  const repo = fixture;
  const sha = (index: number): string => shaOf(repo, `Commit ${index}`);
  const plan = writeTodo([
    { sha: sha(1), action: 'edit', message: 'One and two\n' },
    { sha: sha(2), action: 'squash', message: null },
    { sha: sha(3), action: 'reword', message: 'Three again\n' },
  ]);
  const run = rebaser(repo);
  expect(run(['rebase', '--interactive', shaOf(repo, 'First commit')], plan)).toEqual({ ok: true, answers: [] });
  expect(fs.readFileSync(path.join(repo.path, '.git', 'rebase-merge', 'done'), 'utf8').trim().split('\n').at(-1)).toMatch(new RegExp(`^edit ${sha(1).slice(0, 7)}`));
  fs.writeFileSync(path.join(repo.path, 'files', 'file-1.txt'), 'Edited\n');
  repo.git('add', '--', 'files/file-1.txt');
  expect(run(['rebase', '--continue'], { todo: '', bySha: plan.bySha })).toEqual({ ok: true, answers: ['kept', 'planned', 'planned'] });
  expect(subjects(repo)).toEqual(['First commit', 'One and two', 'Three again']);
  expect(repo.git('show', 'HEAD~1:files/file-1.txt')).toBe('Edited\n');
});

test('a reword and a squash that stop at a conflict keep their planned messages after the resolve, and a pick keeps its own', () => {
  fixture = makeRepo({ commits: 1 });
  const repo = fixture;
  const commit = (text: string, subject: string): string => {
    fs.writeFileSync(path.join(repo.path, 'shared.txt'), text);
    repo.git('add', 'shared.txt');
    repo.git('commit', '-q', '-m', subject);
    return repo.git('rev-parse', 'HEAD').trim();
  };
  const first = repo.git('rev-parse', 'HEAD').trim();
  const a = commit('a\n', 'Commit A');
  const b = commit('b\n', 'Commit B');
  const c = commit('c\n', 'Commit C');
  const tip = c;
  const resolve = (text: string): void => {
    fs.writeFileSync(path.join(repo.path, 'shared.txt'), text);
    repo.git('add', 'shared.txt');
  };
  const run = rebaser(repo);

  const reword = writeTodo([
    { sha: a, action: 'pick', message: null },
    { sha: c, action: 'reword', message: 'C reworded\n' },
    { sha: b, action: 'pick', message: null },
  ]);
  expect(run(['rebase', '--interactive', first], reword).ok).toBe(false);
  resolve('c\n');
  expect(run(['rebase', '--continue'], { todo: '', bySha: reword.bySha })).toMatchObject({ ok: false, answers: ['planned'] });
  resolve('b\n');
  expect(run(['rebase', '--continue'], { todo: '', bySha: reword.bySha })).toEqual({ ok: true, answers: ['kept'] });
  expect(subjects(repo)).toEqual(['First commit', 'Commit A', 'C reworded', 'Commit B']);

  repo.git('reset', '-q', '--hard', tip);
  const squash = writeTodo([
    { sha: a, action: 'pick', message: null },
    { sha: c, action: 'pick', message: 'C and B\n' },
    { sha: b, action: 'squash', message: null },
  ]);
  expect(run(['rebase', '--interactive', first], squash).ok).toBe(false);
  resolve('c\n');
  expect(run(['rebase', '--continue'], { todo: '', bySha: squash.bySha }).ok).toBe(false);
  resolve('b\n');
  expect(run(['rebase', '--continue'], { todo: '', bySha: squash.bySha })).toMatchObject({ ok: true, answers: expect.arrayContaining(['planned']) });
  expect(subjects(repo)).toEqual(['First commit', 'Commit A', 'C and B']);
  expect(repo.git('show', 'HEAD:shared.txt')).toBe('b\n');
});
