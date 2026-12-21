import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '@harness/protocol/config';
import { git } from '@harness/protocol/update';

export const phrasesFile = 'protocol/src/activity-phrases.ts';
export const phrasesMessage = 'Make the Activity phrases of this PC the default list.';

export const phrasesText = (phrases: readonly string[]): string => `export const defaultActivityPhrases = [\n${phrases.map((phrase) => `  ${JSON.stringify(phrase)},\n`).join('')}];\n`;

export async function sendPhrases(checkout: string, env: Record<string, string | undefined>, push: boolean): Promise<{ ok: boolean; text: string }> {
  const settingsFile = path.join(loadConfig(env).dataDir, 'settings.json');
  let phrases: unknown;
  try {
    phrases = (JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as { activityPhrases?: unknown }).activityPhrases;
  } catch {
    return { ok: false, text: `${settingsFile} cannot be read.` };
  }
  if (phrases === undefined) return { ok: true, text: `${settingsFile} has no activityPhrases, so your list is the default list. Nothing to commit.` };
  if (!Array.isArray(phrases) || !phrases.every((phrase) => typeof phrase === 'string')) return { ok: false, text: `activityPhrases in ${settingsFile} is not a list of strings.` };
  const branch = await git(checkout, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch.output !== 'master') return { ok: false, text: `The default list lives on master of the private repo, and this checkout is on ${branch.output}. A commit here would stop the updates of this copy, so nothing is committed.` };
  const file = path.join(checkout, phrasesFile);
  const before = fs.readFileSync(file, 'utf8');
  const text = phrasesText(phrases);
  if (before.replace(/\r\n/g, '\n') === text) return { ok: true, text: 'Your list is the same as the default list. Nothing to commit.' };
  const status = await git(checkout, ['status', '--porcelain', '--', phrasesFile]);
  if (!status.ok) return { ok: false, text: `git status failed:\n${status.output}` };
  if (status.output !== '') return { ok: false, text: `${phrasesFile} has other changes. Commit or discard them, then run the command again.` };
  fs.writeFileSync(file, text);
  const committed = await git(checkout, ['commit', '-q', '-m', phrasesMessage, '--', phrasesFile]);
  if (!committed.ok) {
    fs.writeFileSync(file, before);
    return { ok: false, text: `git commit failed:\n${committed.output}` };
  }
  if (!push) return { ok: true, text: `Committed ${phrases.length} phrases to ${phrasesFile}. Run with -- --push to push them.` };
  const pushed = await git(checkout, ['push', '-q']);
  return pushed.ok ? { ok: true, text: `Committed and pushed ${phrases.length} phrases.` } : { ok: false, text: `Committed ${phrases.length} phrases, but git push failed:\n${pushed.output}` };
}

if (import.meta.main) {
  const result = await sendPhrases(path.resolve(import.meta.dirname, '..'), process.env, process.argv.includes('--push'));
  process.stdout.write(`${result.text}\n`);
  process.exit(result.ok ? 0 : 1);
}
