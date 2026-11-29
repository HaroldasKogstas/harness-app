import { expect, test } from 'vitest';
import { argsOf, bashArgs, commandLine, defaultFlowConfig, expandValues, flowFinishSteps, flowKindOf, flowRemoveSteps, leanSteps, splitArgs, urlValue } from './steps.ts';

const values = { repo: 'C:\\Work\\my repo', sha: 'abc123', file: 'src/a b.txt', ref: 'refs/heads/main', 'ref:short': 'main', force: '' };

test('splitArgs keeps quoted spaces in one argument and reads a doubled quote as a quote', () => {
  expect(splitArgs('diff "${local}"  "${remote}" -x ""a"" "say ""hi"""')).toEqual([
    { text: 'diff', quoted: false },
    { text: '${local}', quoted: true },
    { text: '${remote}', quoted: true },
    { text: '-x', quoted: false },
    { text: 'a', quoted: true },
    { text: 'say "hi"', quoted: true },
  ]);
  expect(splitArgs('   ')).toEqual([]);
  expect(splitArgs('""')).toEqual([{ text: '', quoted: true }]);
});

test('argsOf puts each value in one argument, drops an empty lone value, and names unknown values', () => {
  expect(argsOf('--path ${repo} ${file} ${force} --at=${sha}', values)).toEqual({ args: ['--path', 'C:\\Work\\my repo', 'src/a b.txt', '--at=abc123'], unknown: [] });
  expect(argsOf('"${force}" x', values).args).toEqual(['', 'x']);
  expect(argsOf('$(rm -rf /) ${nope} ${nope}', values)).toEqual({ args: ['$(rm', '-rf', '/)', '${nope}', '${nope}'], unknown: ['nope'] });
  expect(argsOf('${repo:name}', { 'repo:name': 'my repo' }).args).toEqual(['my repo']);
});

test('expandValues encodes link values but keeps the slashes', () => {
  expect(expandValues('https://ci/${ref:short}?f=${file}', { 'ref:short': 'feature/a b', file: 'x&y' }, urlValue).text).toBe('https://ci/feature/a%20b?f=x%26y');
});

test('bashArgs passes each value as an argument and never puts a value into the script', () => {
  const args = bashArgs('echo "${ref:short}" "$repo"', { repo: 'C:\\r', 'ref:short': '$(whoami)', 'bad-name': 'x' });
  expect(args.slice(2)).toEqual(['bash', 'C:\\r', '$(whoami)']);
  expect(args[1]).toBe('repo="${1}"; ref_short="${2}"; shift 2\necho "${ref_short}" "$repo"');
  expect(args[1]).not.toContain('whoami');
});

test('commandLine quotes arguments with spaces', () => {
  expect(commandLine([{ args: ['tag', '-a', 'v1', '-m', 'Release one'] }, { program: 'C:\\Tools\\x.exe', args: [''] }])).toBe('git tag -a v1 -m "Release one" && C:\\Tools\\x.exe ""');
});

test('a release finish merges into main, tags, merges main back into develop, and deletes the branch last', () => {
  const finish = { deleteBranch: true, rebaseFeature: false, noFastForward: false, mergeReleaseBack: true };
  const config = { ...defaultFlowConfig, main: 'main', versionTag: 'v' };
  expect(flowFinishSteps(config, 'release', '1.0', finish, 'First').map((step) => step.args)).toEqual([
    ['checkout', 'main'],
    ['merge', '--no-edit', 'release/1.0'],
    ['tag', '-a', 'v1.0', '-m', 'First'],
    ['checkout', 'develop'],
    ['merge', '--no-edit', 'main'],
    ['branch', '-D', 'release/1.0'],
  ]);
  expect(flowFinishSteps(config, 'hotfix', '1.0.1', { ...finish, deleteBranch: false, mergeReleaseBack: false, noFastForward: true }, '').map((step) => step.args)).toEqual([
    ['checkout', 'main'],
    ['merge', '--no-ff', '--no-edit', 'hotfix/1.0.1'],
    ['tag', 'v1.0.1'],
    ['checkout', 'develop'],
    ['merge', '--no-ff', '--no-edit', 'hotfix/1.0.1'],
  ]);
  expect(flowFinishSteps(config, 'feature', 'x', { ...finish, rebaseFeature: true }, null).map((step) => step.args)).toEqual([
    ['rebase', 'develop', 'feature/x'],
    ['checkout', 'develop'],
    ['merge', '--no-edit', 'feature/x'],
    ['branch', '-D', 'feature/x'],
  ]);
});

test('flowKindOf finds the kind by prefix, and flowRemoveSteps removes each section once', () => {
  expect(flowKindOf(defaultFlowConfig, 'feature/a/b')).toEqual({ kind: 'feature', name: 'a/b' });
  expect(flowKindOf(defaultFlowConfig, 'feature/')).toBeNull();
  expect(flowKindOf(defaultFlowConfig, 'main')).toBeNull();
  expect(flowRemoveSteps(['gitflow.branch.master', 'gitflow.branch.develop', 'gitflow.prefix.feature', 'gitflow.feature.finish.nofastforward', 'user.name']).map((step) => step.args)).toEqual([
    ['config', '--remove-section', 'gitflow.branch'],
    ['config', '--remove-section', 'gitflow.prefix'],
    ['config', '--remove-section', 'gitflow.feature.finish'],
  ]);
});

test('lean branching syncs the named branch and deletes it only after the merge', () => {
  expect(leanSteps('sync', 'topic', 'main', false, true).map((step) => step.args)).toEqual([['rebase', '--autostash', 'main', 'topic']]);
  expect(leanSteps('finish', 'topic', 'main', true, true).map((step) => step.args)).toEqual([
    ['checkout', 'main'],
    ['merge', '--no-ff', '--no-edit', 'topic'],
    ['branch', '-D', 'topic'],
  ]);
});
