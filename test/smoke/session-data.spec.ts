import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const skillId = '5da7a000-0000-4000-8000-0000000000a1';
const inboxId = '5da7a000-0000-4000-8000-0000000000b1';
const ask = "The beam of the lighthouse on the start page turns far too slowly - specifically, one full turn takes more than ten seconds. I want it to be much faster.";

const jsonl = (lines: ReadonlyArray<Record<string, unknown>>): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

test('a Session with no title whose first Prompt is a long skill command shows the short form in the Sidebar and the Tab, with the longer text on hover', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'the-motor');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const content = `<command-message>mattpocock-skills:grill-with-docs</command-message>\n<command-name>/mattpocock-skills:grill-with-docs</command-name>\n<command-args>${ask}</command-args>`;
    fs.writeFileSync(path.join(project, `${skillId}.jsonl`), jsonl([{ type: 'user', uuid: 'k-p1', parentUuid: null, sessionId: skillId, entrypoint: 'cli', cwd: folder, timestamp: new Date().toISOString(), message: { role: 'user', content } }]));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    const short = "The beam of the lighthouse on the start page turns far too…";
    const row = page.getByTestId('sidebar-list').locator(`[data-session="${skillId}"]`);
    const name = row.getByTestId('row-name');
    await expect(name).toHaveText(short);
    await expect(row).toHaveAttribute('title', `/mattpocock-skills:grill-with-docs ${ask}\nCLI`);
    await name.click();
    const label = page.getByTestId('tab').first().getByText(short);
    await expect(label).toBeVisible();
    await label.hover();
    await expect(page.getByTestId('hover-text')).toContainText(`/mattpocock-skills:grill-with-docs ${ask}`);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});

test('with Unread only, a Session with three unread events shows one row, its Error with +2, the Inbox count is 1, and with Unread only off each event has its row', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const folder = path.join(path.dirname(instance.dataDir), 'inbox-project');
    fs.mkdirSync(folder);
    const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${inboxId}.jsonl`);
    const base = { sessionId: inboxId, entrypoint: 'cli', cwd: folder, isSidechain: false };
    const at = (step: number): string => new Date(Date.now() + step * 1000).toISOString();
    const prompt = (uuid: string, parent: string | null, step: number, text: string) => ({ ...base, type: 'user', uuid, parentUuid: parent, timestamp: at(step), message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed' });
    const task = (uuid: string, parent: string, step: number, name: string) => ({ ...base, type: 'user', uuid, parentUuid: parent, timestamp: at(step), message: { role: 'user', content: `<task-notification>
<task-id>${name}</task-id>
<status>completed</status>
<summary>The ${name} task ended.</summary>
</task-notification>` }, origin: { kind: 'task-notification' } });
    const reply = (uuid: string, parent: string, step: number, text: string, extra: Record<string, unknown> = {}) => ({ ...base, type: 'assistant', uuid, parentUuid: parent, timestamp: at(step), message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' }, ...extra });
    fs.writeFileSync(file, jsonl([prompt('i-p0', null, -3000, 'Look at the lighthouse.'), reply('i-r0', 'i-p0', -2990, 'It fades in.'), { ...base, type: 'custom-title', customTitle: 'Lighthouse beam' }]));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await expect(page.getByTestId('sidebar-list').locator(`[data-session="${inboxId}"]`)).toBeVisible();
    const inboxButton = page.getByTestId('page-buttons').getByRole('button', { name: /^Inbox/ });
    await inboxButton.click();
    const block = page.getByRole('region', { name: 'Waiting for you' });
    const listRows = page.getByRole('list', { name: 'Events' }).getByTestId('inbox-row');
    await expect(listRows.filter({ hasText: 'It fades in.' })).toHaveCount(1);
    await expect(listRows.filter({ hasText: 'Look at the lighthouse.' })).toHaveCount(1);
    const before = await listRows.count();

    fs.appendFileSync(
      file,
      jsonl([
        prompt('i-p1', 'i-r0', 1, 'Make the beam brighter.'),
        reply('i-r1', 'i-p1', 2, 'The beam now sweeps in from the left.'),
        task('i-t2', 'i-r1', 3, 'build'),
        reply('i-r2', 'i-t2', 4, 'The build task is done, and the new window is in.'),
        task('i-t3', 'i-r2', 5, 'tests'),
        reply('i-e3', 'i-t3', 6, 'Failed to authenticate. API Error: 403', { isApiErrorMessage: true, error: 'authentication_failed', apiErrorStatus: 403 }),
      ]),
    );

    await expect(inboxButton.locator('.count')).toHaveText('1');
    await expect(block.getByTestId('inbox-row')).toHaveCount(1);
    await expect(listRows).toHaveCount(before + 3);

    await page.getByRole('checkbox', { name: 'Unread only' }).check();
    await expect(listRows).toHaveCount(0);
    await expect(block.getByTestId('inbox-row')).toHaveCount(1);
    await expect(block.getByTestId('inbox-row')).toContainText('Failed to authenticate.');
    await expect(block.getByTestId('inbox-more')).toHaveText('+2');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
