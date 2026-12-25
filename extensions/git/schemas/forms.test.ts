import { expect, test } from 'vitest';
import type { z } from '@harness/extension-api';
import { RefName, RemoteUrl, RepoPath, Revision, SaveTarget } from './forms.ts';
import { s1 } from './s1.ts';
import { s2 } from './s2.ts';
import { s3 } from './s3.ts';
import { s4 } from './s4.ts';

type Def = { type: string; shape?: Record<string, z.ZodType>; element?: z.ZodType; options?: z.ZodType[]; innerType?: z.ZodType; keyType?: z.ZodType; valueType?: z.ZodType; items?: z.ZodType[]; in?: z.ZodType };

const id = 'an ID that the Extension made: only a key of a map or a compare, never a git argument';
const kept = 'a value of the UI that the Extension only stores, or compares with names that git gave, never a git argument';
const lookup = 'a name that the Extension looks up in its own list, never a git argument';
const message = 'a text that goes to git only through a file, through stdin, or as the argument of an option that always takes one';
const command = 'a custom command of the user: it runs as a program by design, not as a git argument';

const free: Record<string, string> = {
  '*.repo': id,
  'closeRepos.repos[]': id,
  'sessionFolder.sessionId': id,
  'logRows.snapshot': id,
  'cancelJob.job': id,
  'cancelOperation.id': id,
  'answerPrompt.id': id,
  'applyLines.stamp': id,
  'commandRemove.id': id,
  'commandMove.id': id,
  'commandRun.id': id,
  'commandAllow.hash': id,
  'workspaceSave.repos[]': id,
  'setView.patch.commit': kept,
  'setView.patch.sidebar.open[]': kept,
  'setView.patch.sidebar.filter': kept,
  'setView.patch.pinned[]': kept,
  'setView.patch.hidden[]': kept,
  'setView.patch.solo[]': kept,
  'setView.patch.log.collapsed[]': kept,
  'showRepo.page': kept,
  'setLayout.columns{key}': kept,
  'setPane.key': kept,
  'setDialogMemory.patchFolder': kept,
  'setDialogMemory.cloneFolder': kept,
  'setDialogMemory.branchPrefix': kept,
  'setDialogMemory.choices{key}': kept,
  'setDialogMemory.choices{value}': kept,
  'setMarks.authors{key}': kept,
  'setMarks.trackers[].pattern': kept,
  'setMarks.trackers[].url': kept,
  'workspaceSave.name': kept,
  'workspaceSave.was': kept,
  'workspaceRemove.name': kept,
  'workspaceSwitch.name': kept,
  'managerEdit.name': kept,
  'tabMark.name': kept,
  'tabMark.color': kept,
  'tabMark.workspace': kept,
  'forgetSearch.text': kept,
  'setDraft.subject': kept,
  'setDraft.description': kept,
  'avatar.email': 'an email that the Extension hashes for an avatar URL, never a git argument',
  'refNameCheck.name': 'the text of a name field: refNameProblem refuses an option-like name before git sees it',
  'mergeToolRun.tool': lookup,
  'toolRun.tool': lookup,
  'gitignoreAdd.name': lookup,
  'search.text': 'a search text: only the value of -G, a pathspec after --, or a compare in the log worker',
  'commit.subject': message,
  'commit.description': message,
  'stashSave.message': message,
  'stashRename.message': message,
  'restoreDeleted.deleted.stashes[].message': message,
  'answerPrompt.text': message,
  'tagCreate.message': message,
  'worktreeLock.reason': message,
  'rebaseRun.rows[].message': message,
  'conflictSave.text': message,
  'conflictSave.was': 'the text of the file at the open of the resolver, only compared with the file',
  'flow.tagMessage': message,
  'applyLines.lines[].text': message,
  'linesPatch.lines[].text': message,
  'patchCheck.text': message,
  'patchApply.text': message,
  'setRepoSettings.userName': 'a config value after --end-of-options of git config',
  'setRepoSettings.userEmail': 'a config value after --end-of-options of git config',
  'setRepoSettings.globalName': 'a config value after --end-of-options of git config',
  'setRepoSettings.globalEmail': 'a config value after --end-of-options of git config',
  'ignore.pattern': 'a line that the Extension writes into .gitignore, never a git argument',
  'lfsRun.pattern': 'a pattern after -- of git lfs track and untrack',
  'commandSave.command.id': command,
  'commandSave.command.name': command,
  'commandSave.command.program': command,
  'commandSave.command.args': command,
  'commandSave.command.script': command,
  'commandSave.command.url': command,
  'commandSave.command.controls[].name': command,
  'commandSave.command.controls[].label': command,
  'commandSave.command.controls[].value': command,
  'commandRun.values{key}': command,
  'commandRun.values{value}': command,
};

const pathForm = (leaf: z.ZodType): boolean => !leaf.safeParse('a\nb').success;

function leaves(schema: z.ZodType, at: string, found: Array<[string, z.ZodType]>): void {
  const def = (schema as unknown as { _zod: { def: Def } })._zod.def;
  if (def.type === 'string') found.push([at, schema]);
  else if (def.type === 'object') for (const [key, value] of Object.entries(def.shape ?? {})) leaves(value, at === '' ? key : `${at}.${key}`, found);
  else if (def.type === 'array' && def.element !== undefined) leaves(def.element, `${at}[]`, found);
  else if (def.type === 'union') for (const option of def.options ?? []) leaves(option, at, found);
  else if (def.type === 'record' && def.keyType !== undefined && def.valueType !== undefined) {
    leaves(def.keyType, `${at}{key}`, found);
    leaves(def.valueType, `${at}{value}`, found);
  } else if (def.type === 'tuple') for (const item of def.items ?? []) leaves(item, `${at}()`, found);
  else if (def.type === 'pipe' && def.in !== undefined) leaves(def.in, at, found);
  else if (def.innerType !== undefined) leaves(def.innerType, at, found);
}

test('each string of an action input of the Git page refuses an option-like value, has a path form, or is a free text field with a reason', () => {
  const actions: Record<string, { input: z.ZodType }> = { ...s1.actions, ...s2.actions, ...s3.actions, ...s4.actions };
  const open = new Set<string>();
  for (const [action, spec] of Object.entries(actions)) {
    const found: Array<[string, z.ZodType]> = [];
    leaves(spec.input, '', found);
    for (const [at, leaf] of found) {
      const key = `${action}.${at}`;
      if (!leaf.safeParse('--output=x').success && !leaf.safeParse('-x').success) continue;
      if (pathForm(leaf)) continue;
      if (free[key] === undefined && free[`*.${at}`] === undefined) open.add(key);
    }
  }
  expect([...open]).toEqual([]);
});

test('a refused value gives a plain text, and the forms keep normal names, revisions, URLs, and paths', () => {
  const tag = s3.actions.tagCreate.input.safeParse({ repo: 'r', name: '--file=x', at: 'HEAD', message: null, push: false, remote: null });
  expect(tag.error?.issues.map((issue) => issue.message)).toEqual(['A name cannot start with "-".']);
  for (const name of ['main', 'feature/new-thing', 'origin/main', 'refs/heads/main', 'v1.0']) expect(RefName.safeParse(name).success).toBe(true);
  for (const name of ['-x', 'a b', 'a..b', 'a:b', 'x.lock', '/x', 'a//b', '.x', `a${'\x01'}b`, 'x'.repeat(251)]) expect(RefName.safeParse(name).success).toBe(false);
  for (const rev of ['HEAD~2', 'main@{1}', 'stash@{0}', 'a..b', ':', 'v1^{commit}', 'refs/remotes/origin/main']) expect(Revision.safeParse(rev).success).toBe(true);
  for (const rev of ['-x', '--output=x', 'a b', 'a\tb', '']) expect(Revision.safeParse(rev).success).toBe(false);
  for (const url of ['https://example.com/demo.git', 'git@example.com:demo/demo-game.git', 'C:\\work\\demo.git']) expect(RemoteUrl.safeParse(url).success).toBe(true);
  for (const url of ['--upload-pack=x', ' -x', 'ext::sh -c x', 'fd::3', 'a\nb']) expect(RemoteUrl.safeParse(url).success).toBe(false);
  for (const file of ['src/main.ts', '-x.txt', 'docs/a b.md', '']) expect(RepoPath.safeParse(file).success).toBe(true);
  for (const file of ['..\\..\\outside.txt', 'a/../../b', 'C:\\work\\demo\\x', '/x', '\\x', '.git/hooks/pre-commit', 'sub/.GIT./config', 'GIT~1\\hooks\\x', '.git::$INDEX_ALLOCATION/config', 'a\nb']) expect(RepoPath.safeParse(file).success).toBe(false);
  expect(SaveTarget.safeParse('C:\\work\\demo\\fix.patch').success).toBe(true);
  for (const target of ['C:\\work\\demo\\.git\\hooks\\reference-transaction', 'C:\\work\\demo\\.Git\\config', 'C:/work/demo/.git/hooks/pre-push']) {
    expect(SaveTarget.safeParse(target).error?.issues[0]?.message).toBe('A file cannot be saved into a .git folder.');
  }
});
