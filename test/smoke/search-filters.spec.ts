import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';

const ids = { source: '5ea4d000-0000-4000-8000-0000000000a1', fork: '5ea4d000-0000-4000-8000-0000000000a2', app: '5ea4d000-0000-4000-8000-0000000000b1', late: '5ea4d000-0000-4000-8000-0000000000b2' };

type Line = Record<string, unknown>;

function writeSession(instance: TestInstance, folder: string, sessionId: string, lines: Line[]): string {
  const project = path.join(instance.claudeDir, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const file = path.join(project, `${sessionId}.jsonl`);
  fs.appendFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  return file;
}

const line = (sessionId: string, folder: string, uuid: string, parentUuid: string | null, second: number, type: 'user' | 'assistant', text: string, extra: Line = {}): Line => ({
  sessionId,
  cwd: folder,
  entrypoint: 'cli',
  isSidechain: false,
  uuid,
  parentUuid,
  timestamp: new Date(Date.UTC(2026, 9, 3, 10, 0, second)).toISOString(),
  type,
  message: type === 'user' ? { role: 'user', content: text } : { id: `msg-${uuid}`, role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text }], stop_reason: 'end_turn' },
  ...(type === 'user' ? { origin: { kind: 'human' } } : {}),
  ...extra,
});

const rows = (page: Page): Promise<string[]> => page.getByTestId('search-result').evaluateAll((items) => items.map((item) => item.getAttribute('data-session') ?? ''));

test('filter the Search page by Project and Origin, sort by Last activity and Size, open "+1 Fork", and see "1 new" when a transcript gets a match', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    const root = path.dirname(instance.dataDir);
    const zoo = path.join(root, 'zoo-project');
    const farm = path.join(root, 'farm-project');
    for (const folder of [zoo, farm]) fs.mkdirSync(folder);
    const sourceLines = [line(ids.source, zoo, 's1', null, 0, 'user', 'Feed the zebra.'), line(ids.source, zoo, 's2', 's1', 1, 'assistant', 'The zebra is fed.')];
    writeSession(instance, zoo, ids.source, sourceLines);
    const copied = { forkedFrom: { sessionId: ids.source, messageUuid: 's2' } };
    writeSession(instance, zoo, ids.fork, [
      { ...line(ids.fork, zoo, 'f1', null, 0, 'user', 'Feed the zebra.'), ...copied },
      { ...line(ids.fork, zoo, 'f2', 'f1', 1, 'assistant', 'The zebra is fed.'), ...copied },
      line(ids.fork, zoo, 'f3', 'f2', 5, 'user', 'Now the goats.'),
    ]);
    writeSession(instance, farm, ids.app, [line(ids.app, farm, 'a1', null, 0, 'user', 'A zebra on the farm, with a much longer text to make this transcript the biggest one of all.', { entrypoint: 'claude-desktop' })]);
    const late = writeSession(instance, farm, ids.late, [line(ids.late, farm, 'l1', null, 0, 'user', 'Nothing to see.')]);
    instance.build();
    harness = await launchWindow(instance);
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await page.getByTestId('page-buttons').getByRole('button', { name: 'Search', exact: true }).click();
    const main = page.getByRole('searchbox', { name: 'Main box' });
    await expect(main).toBeFocused();
    await page.keyboard.type('zebra');
    await expect.poll(() => rows(page), { timeout: 15000 }).toHaveLength(2);
    const sort = page.getByRole('combobox', { name: 'Sort' });
    const sortBy = async (name: string): Promise<void> => {
      await sort.click();
      await page.getByRole('listbox', { name: 'Sort' }).getByRole('option', { name, exact: true }).click();
      await expect(sort).toHaveText(`Sort: ${name}`);
    };
    await sortBy('Last activity');
    await expect(page.getByRole('button', { name: 'Descending, click to invert' })).toBeVisible();
    await expect.poll(() => rows(page)).toEqual([ids.source, ids.app]);

    await page.getByRole('button', { name: '+1 Fork' }).click();
    await expect.poll(() => rows(page)).toEqual([ids.source, ids.fork, ids.app]);

    const top = async (): Promise<string[]> => (await rows(page)).filter((id) => id !== ids.fork);
    await sortBy('Size');
    const largestFirst = await top();
    await page.getByRole('button', { name: 'Descending, click to invert' }).click();
    await expect(page.getByRole('button', { name: 'Ascending, click to invert' })).toBeVisible();
    await expect.poll(top).toEqual([...largestFirst].reverse());

    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Filters' });
    await filters.getByRole('checkbox', { name: 'App' }).click();
    await expect.poll(top).toEqual([ids.source]);
    await expect(page.getByRole('button', { name: 'Filters, 1 on' })).toBeVisible();
    await filters.getByRole('button', { name: 'Reset the filters' }).click();
    await expect.poll(top).toHaveLength(2);
    await page.keyboard.press('Escape');
    await expect(filters).toBeHidden();
    await page.getByRole('button', { name: 'All Projects' }).click();
    const list = page.getByRole('dialog', { name: 'Projects' });
    await list.getByRole('checkbox').first().uncheck();
    await expect(page.getByRole('button', { name: 'zoo-project', exact: true })).toBeVisible();
    await expect.poll(top).toEqual([ids.source]);
    await list.getByRole('button', { name: 'Select all' }).click();
    await expect.poll(top).toHaveLength(2);
    await page.getByTestId('count-line').click();
    await expect(list).toBeHidden();

    fs.appendFileSync(late, `${JSON.stringify(line(ids.late, farm, 'l2', 'l1', 9, 'assistant', 'A zebra came late.'))}\n`);
    await expect(page.getByTestId('new-bar')).toHaveText('1 new · refresh', { timeout: 15000 });
    expect(await top()).toHaveLength(2);
    await page.getByTestId('new-bar').click();
    await expect.poll(() => rows(page)).toContain(ids.late);
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
