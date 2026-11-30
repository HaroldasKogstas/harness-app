import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTestInstance, repo } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const day = 24 * 60 * 60 * 1000;

function modelsTranscript(replies: Array<[model: string, daysAgo: number, tokens: number]>): string {
  const sessionId = 'c0105000-0000-4000-8000-000000000001';
  const common = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\\work\\app', sessionId, version: '2.1.316' };
  return replies
    .flatMap(([model, ago, tokens], index) => {
      const time = Date.now() - ago * day - 60_000;
      return [
        { ...common, parentUuid: index === 0 ? null : `r${index - 1}`, type: 'user', message: { role: 'user', content: `Made-up task ${index}.` }, uuid: `p${index}`, timestamp: new Date(time).toISOString() },
        { ...common, parentUuid: `p${index}`, type: 'assistant', message: { id: `msg_models_${index}`, role: 'assistant', model, content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }, uuid: `r${index}`, timestamp: new Date(time + 1000).toISOString() },
      ];
    })
    .map((line) => `${JSON.stringify(line)}\n`)
    .join('');
}

const swatchColors = (page: Page): Promise<Record<string, string>> =>
  page
    .getByRole('region', { name: 'Usage and Cost' })
    .getByRole('list', { name: 'Legend' })
    .getByRole('listitem')
    .evaluateAll((items) => Object.fromEntries(items.map((item) => [item.textContent ?? '', getComputedStyle(item.querySelector('[data-testid="swatch"]') as HTMLElement).backgroundColor])));

test('the Stats button opens the Stats page, a model has the color of its all-time rank in each range, and a new range and stack stay after a reload', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-app');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'sessions', 'app.jsonl'), path.join(project, '5e55a0f1-0000-4000-8000-000000000001.jsonl'));
    fs.writeFileSync(
      path.join(project, 'c0105000-0000-4000-8000-000000000001.jsonl'),
      modelsTranscript([
        ['claude-opus-5-5', 40, 900_000],
        ['claude-sonnet-5-5', 20, 400_000],
        ['claude-sonnet-5-5', 9, 300_000],
        ['claude-haiku-5-5', 5, 150_000],
        ['claude-fable-5', 3, 120_000],
        ['claude-haiku-5-5', 2, 100_000],
        ['claude-fable-5', 1, 90_000],
        ['claude-haiku-5-5', 0, 60_000],
        ['claude-sonnet-5-5', 0, 20_000],
      ]),
    );
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);

    await page.getByTestId('top-module').getByRole('button', { name: /^Stats/ }).click();
    const stats = page.getByTestId('page');
    await expect(stats.getByRole('heading', { name: 'Stats', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab').first()).toContainText('Stats');
    await expect(stats.getByText(/come from the transcripts on this PC/)).toBeVisible();

    const opus = 'rgb(245, 115, 59)';
    const sonnet = 'rgb(244, 169, 58)';
    const haiku = 'rgb(74, 144, 226)';
    const fable = 'rgb(43, 179, 163)';
    await expect.poll(() => swatchColors(page), { timeout: 15000 }).toMatchObject({ 'claude-sonnet-5-5': sonnet, 'claude-haiku-5-5': haiku, 'claude-fable-5': fable });
    await stats.getByRole('region', { name: 'Usage and Cost' }).screenshot({ path: path.join(repo, 'test-results', 'ux2-stats-colors.png') });
    await choose(stats.getByRole('region', { name: 'Usage and Cost' }).getByRole('combobox', { name: 'Range' }), 'today');
    await expect.poll(() => swatchColors(page)).toEqual({ 'claude-haiku-5-5': haiku, 'claude-sonnet-5-5': sonnet });
    await choose(stats.getByRole('region', { name: 'Usage and Cost' }).getByRole('combobox', { name: 'Range' }), '7d');
    await expect.poll(() => swatchColors(page)).toEqual({ 'claude-haiku-5-5': haiku, 'claude-fable-5': fable, 'claude-sonnet-5-5': sonnet });
    await choose(stats.getByRole('region', { name: 'Usage and Cost' }).getByRole('combobox', { name: 'Range' }), 'all');
    await expect.poll(() => swatchColors(page)).toMatchObject({ 'claude-opus-5-5': opus, 'claude-sonnet-5-5': sonnet, 'claude-haiku-5-5': haiku, 'claude-fable-5': fable });

    await choose(stats.getByRole('region', { name: 'Usage and Cost' }).getByRole('combobox', { name: 'Range' }), 'all');
    await choose(stats.getByRole('combobox', { name: 'Stack by' }), 'project');
    await expect(stats.getByRole('region', { name: 'Totals' }).getByRole('button')).not.toHaveCount(0, { timeout: 15000 });
    await expect(stats.getByTestId('bar')).not.toHaveCount(0);
    const other = stats.getByRole('region', { name: 'Other stats' });
    await expect(stats.getByRole('region', { name: 'Activity' })).toContainText('active day');
    await expect(stats.getByRole('region', { name: 'Activity' }).getByTestId('heat-cell')).not.toHaveCount(0);
    await expect(other.getByRole('group', { name: 'Records' })).toContainText('Biggest day');
    await page.screenshot({ path: path.join(repo, 'test-results', 'stats.png') });

    await page.reload();
    await expect(stats.getByRole('region', { name: 'Usage and Cost' }).getByRole('combobox', { name: 'Range' })).toHaveAttribute('data-value', 'all');
    await expect(stats.getByRole('combobox', { name: 'Stack by' })).toHaveAttribute('data-value', 'project');
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
