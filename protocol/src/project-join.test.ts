import { expect, test } from 'vitest';
import { joinProjects, peerProjectKey, repoKeyOf, splitProjectKey, type OwnProject, type PeerProject } from './project-join.ts';

test('the https form and the ssh form of a remote give one key', () => {
  for (const url of [
    'https://github.com/Demo/Game.git',
    'https://github.com/demo/game',
    'https://github.com/demo/game/',
    'http://github.com:8080/demo/game.git',
    'ssh://git@github.com/demo/game.git',
    'ssh://git@github.com:22/demo/game.git',
    'ssh://git@ssh.github.com:443/demo/game.git',
    'git@github.com:Demo/game.git',
    'github.com:demo/game',
  ])
    expect(repoKeyOf(url), url).toBe('github.com/demo/game');
  expect(repoKeyOf('git@git.example.com:group/sub/game.git')).toBe('git.example.com/group/sub/game');
  expect(repoKeyOf('https://github.com/demo/game.git', 'Tools\\Editor')).toBe('github.com/demo/game#tools/editor');
});

test('no user name and no token of a remote comes through', () => {
  for (const url of [
    'https://ghp_SECRET@github.com/demo/game.git',
    'https://demo-user:SECRET@github.com/demo/game.git',
    'https://x-access-token:SECRET@github.com/demo/game.git',
    'https://github.com/demo/game.git?token=SECRET',
    'https://github.com/demo/game.git#SECRET',
    'ssh://demo-user:SECRET@github.com/demo/game.git',
    'SECRET@github.com:demo/game.git',
  ])
    expect(repoKeyOf(url), url).toBe('github.com/demo/game');
  for (const url of ['demo-user:SECRET@github.com:demo/game.git', 'https://github.com/SECRET@demo/game.git', 'https://github.com/a:SECRET/game.git']) expect(repoKeyOf(url), url).toBeNull();
});

test('a folder, a file address, and an odd address give no key', () => {
  for (const url of ['', 'C:\\work\\demo', 'C:/work/demo', '\\\\server\\share\\demo', '/srv/git/demo.git', '../demo', 'file:///C:/work/demo', 'ext::sh -c demo', 'ext::demo/x', 'https://github.com', 'https://github.com/.git', 'https://', 'demo', 'git@github.com:../demo', 'https://git hub.com/demo/game']) expect(repoKeyOf(url), url).toBeNull();
});

const own = (path: string, repo?: string, newest = 1): OwnProject => ({ path, name: path.split('\\').at(-1) ?? path, repo, newest });
const peer = (device: string, path: string, repo?: string, newest = 1): PeerProject => ({ ...own(path, repo, newest), device });
const homeOf = (homes: ReturnType<typeof joinProjects>, device: string, path: string): string | undefined => homes.get(peerProjectKey(device, path))?.path;
const game = 'github.com/demo/game';

test('the same folder joins with no regard to case and slashes, also when the repos differ', () => {
  const homes = joinProjects([own('D:\\work\\Demo', 'github.com/demo/demo')], [peer('laptop', 'd:/work/demo/', 'github.com/demo/demo-app')], []);
  expect(homeOf(homes, 'laptop', 'D:\\work\\demo')).toBe('D:\\work\\Demo');
});

test('the same repo at another folder joins', () => {
  const homes = joinProjects([own('C:\\work\\game', game)], [peer('laptop', 'D:\\code\\game', game), peer('laptop', 'D:\\code\\other', 'github.com/demo/other')], []);
  expect(homeOf(homes, 'laptop', 'D:\\code\\game')).toBe('C:\\work\\game');
  expect(homes.get(peerProjectKey('laptop', 'D:\\code\\other'))).toEqual({ path: 'D:\\code\\other', name: 'other', own: false });
});

test('of two clones here, the one with the same folder name wins, then the newest, and the choice does not jump later', () => {
  const clones = [own('C:\\work\\copy', game, 9), own('C:\\work\\game', game, 1)];
  expect(homeOf(joinProjects(clones, [peer('laptop', 'D:\\code\\game', game)], []), 'laptop', 'D:\\code\\game')).toBe('C:\\work\\game');
  const other = peer('laptop', 'D:\\code\\third', game);
  const first = joinProjects(clones, [other], []);
  expect(homeOf(first, 'laptop', other.path)).toBe('C:\\work\\copy');
  expect(homeOf(joinProjects([own('C:\\work\\copy', game, 9), own('C:\\work\\game', game, 20)], [other], [], first), 'laptop', other.path)).toBe('C:\\work\\copy');
});

test('two clones on one PC stay two Projects', () => {
  const homes = joinProjects([own('C:\\work\\game', game)], [peer('laptop', 'D:\\code\\game', game), peer('laptop', 'D:\\code\\game-2', game)], []);
  expect(homeOf(homes, 'laptop', 'D:\\code\\game')).toBe('C:\\work\\game');
  expect(homeOf(homes, 'laptop', 'D:\\code\\game-2')).toBe('D:\\code\\game-2');
});

test('two other PCs with one repo and no Project here share one place', () => {
  const homes = joinProjects([], [peer('b-server', 'E:\\game', game, 9), peer('a-laptop', 'D:\\code\\game', game)], []);
  expect(homeOf(homes, 'a-laptop', 'D:\\code\\game')).toBe('D:\\code\\game');
  expect(homeOf(homes, 'b-server', 'E:\\game')).toBe('D:\\code\\game');
});

test('the choice of the user wins over the folder and the repo', () => {
  const here = [own('C:\\work\\game', game), own('C:\\work\\demo')];
  const there = [peer('laptop', 'C:\\work\\game', game), peer('laptop', 'D:\\old\\demo-1')];
  const homes = joinProjects(here, there, [
    { device: 'laptop', project: 'C:\\work\\game', joined: null },
    { device: 'laptop', project: 'D:\\old\\demo-1', joined: 'C:\\work\\demo' },
  ]);
  expect(homes.get(peerProjectKey('laptop', 'C:\\work\\game'))).toEqual({ path: splitProjectKey('laptop', 'C:\\work\\game'), name: 'game', own: false });
  expect(homeOf(homes, 'laptop', 'D:\\old\\demo-1')).toBe('C:\\work\\demo');
  expect(homeOf(joinProjects([], there, [{ device: 'laptop', project: 'D:\\old\\demo-1', joined: 'C:\\work\\demo' }]), 'laptop', 'D:\\old\\demo-1')).toBe('D:\\old\\demo-1');
});

test('a split or a merge by hand moves only that Project: another clone of the same PC neither moves in nor moves out', () => {
  const here = [own('C:\\work\\game', game), own('C:\\work\\site')];
  const there = [peer('laptop', 'D:\\code\\game', game), peer('laptop', 'D:\\code\\copy', game), peer('laptop', 'D:\\code\\notes')];
  const split = joinProjects(here, there, [{ device: 'laptop', project: 'D:\\code\\game', joined: null }]);
  expect(homeOf(split, 'laptop', 'D:\\code\\game')).toBe(splitProjectKey('laptop', 'D:\\code\\game'));
  expect(homeOf(split, 'laptop', 'D:\\code\\copy')).toBe('D:\\code\\copy');
  expect(homeOf(joinProjects(here, there, [], split), 'laptop', 'D:\\code\\game')).toBe('C:\\work\\game');
  const merged = joinProjects(here, there, [{ device: 'laptop', project: 'D:\\code\\notes', joined: 'C:\\work\\game' }]);
  expect(['game', 'copy', 'notes'].map((name) => homeOf(merged, 'laptop', `D:\\code\\${name}`))).toEqual(['C:\\work\\game', 'D:\\code\\copy', 'C:\\work\\game']);
});

test('a PC with an old version sends no repo, so only the folder joins', () => {
  const homes = joinProjects([own('C:\\work\\game', game), own('C:\\work\\demo')], [peer('laptop', 'D:\\code\\game'), peer('laptop', 'C:\\work\\demo')], []);
  expect(homeOf(homes, 'laptop', 'D:\\code\\game')).toBe('D:\\code\\game');
  expect(homeOf(homes, 'laptop', 'C:\\work\\demo')).toBe('C:\\work\\demo');
});

test('a Project in a folder of the other PC joins the Project of that PC, and a real copy of the repo on this PC comes first', () => {
  const mapped: OwnProject = { ...own('Q:\\code\\demo', undefined, 9), on: { device: 'desk', path: 'D:\\code\\demo' } };
  const there = peer('desk', 'D:\\code\\demo');
  const homeIn = (projects: OwnProject[], project = there) => joinProjects(projects, [project], []).get(peerProjectKey('desk', project.path));
  expect(homeIn([mapped])).toEqual({ path: 'Q:\\code\\demo', name: 'demo', own: true });
  expect(homeIn([mapped], peer('desk', 'D:\\code\\other'))?.own).toBe(false);
  const repo = 'github.com/demo/demo';
  expect(homeIn([{ ...mapped, repo }, own('C:\\work\\demo', repo, 1)], peer('desk', 'D:\\code\\demo', repo))?.path).toBe('C:\\work\\demo');
});
