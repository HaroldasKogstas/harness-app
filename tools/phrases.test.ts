import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import { phrasesFile, phrasesMessage, phrasesText, sendPhrases } from './phrases.ts';

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true }).trim();
let tmp = '';

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

test('npm run phrases commits only the phrase file with the list of the data folder, pushes only with --push, and stops on the same list or a changed file', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-phrases-'));
  git(tmp, 'init', '-q', '--bare', '-b', 'master', 'origin');
  git(tmp, 'clone', '-q', 'origin', 'checkout');
  const checkout = path.join(tmp, 'checkout');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['core.autocrlf', 'false']]) git(checkout, 'config', key!, value!);
  fs.mkdirSync(path.join(checkout, 'protocol', 'src'), { recursive: true });
  fs.writeFileSync(path.join(checkout, phrasesFile), phrasesText(['Baking']));
  fs.writeFileSync(path.join(checkout, 'other.txt'), 'a');
  git(checkout, 'add', '-A');
  git(checkout, 'commit', '-q', '-m', 'Start');
  git(checkout, 'push', '-q', 'origin', 'master');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(dataDir);
  const settings = (phrases?: string[]) => fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 1, pipeName: String.raw`\\.\pipe\harness-phrases-test`, claudeFolder: tmp, activityPhrases: phrases }));
  const run = (push = false) => sendPhrases(checkout, { HARNESS_DATA_DIR: dataDir }, push);

  settings();
  expect((await run()).text).toContain('Nothing to commit');
  settings(['Baking']);
  expect(await run()).toEqual({ ok: true, text: 'Your list is the same as the default list. Nothing to commit.' });

  settings(['Mining Bitcoin', '¯\\_(ツ)_/¯']);
  fs.writeFileSync(path.join(checkout, 'other.txt'), 'b');
  git(checkout, 'add', 'other.txt');
  expect((await run()).ok).toBe(true);
  expect(git(checkout, 'log', '-1', '--format=%s')).toBe(phrasesMessage);
  expect(git(checkout, 'show', '--name-only', '--format=', 'HEAD')).toBe(phrasesFile);
  expect(git(checkout, 'diff', '--cached', '--name-only')).toBe('other.txt');
  const written = pathToFileURL(path.join(checkout, phrasesFile)).href;
  expect(((await import(written)) as { defaultActivityPhrases: string[] }).defaultActivityPhrases).toEqual(['Mining Bitcoin', '¯\\_(ツ)_/¯']);
  expect(git(checkout, 'rev-parse', 'origin/master')).not.toBe(git(checkout, 'rev-parse', 'HEAD'));

  settings(['Brewing']);
  fs.appendFileSync(path.join(checkout, phrasesFile), '\n');
  expect(await run(true)).toEqual({ ok: false, text: `${phrasesFile} has other changes. Commit or discard them, then run the command again.` });
  git(checkout, 'checkout', '--', phrasesFile);

  expect((await run(true)).ok).toBe(true);
  expect(git(tmp, '--git-dir', 'origin', 'log', '-1', '--format=%s', 'master')).toBe(phrasesMessage);

  git(checkout, 'checkout', '-q', '-b', 'release');
  settings(['Roasting']);
  const head = git(checkout, 'rev-parse', 'HEAD');
  expect(await run()).toMatchObject({ ok: false, text: expect.stringContaining('this checkout is on release') });
  expect([git(checkout, 'rev-parse', 'HEAD'), git(checkout, 'status', '--porcelain', '--', phrasesFile)]).toEqual([head, '']);
});
