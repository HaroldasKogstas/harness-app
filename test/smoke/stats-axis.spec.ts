import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator } from '@playwright/test';
import { createTestInstance, repo, type TestInstance } from '../helpers/instance.ts';
import { launchWindow, type HarnessWindow } from '../helpers/window.ts';
import { choose } from '../helpers/controls.ts';

const day = 24 * 60 * 60 * 1000;
const sessionId = 'c0105000-0000-4000-8000-000000000002';

function longTranscript(days: number): string {
  const common = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\\work\\app', sessionId, version: '2.1.316' };
  const lines: unknown[] = [];
  for (let ago = days - 1; ago >= 0; ago--) {
    if (ago % 5 === 3) continue;
    const index = lines.length;
    const time = Date.now() - ago * day - 60_000;
    const model = ago % 4 === 0 ? 'claude-sonnet-5-5' : 'claude-opus-5-5';
    lines.push(
      { ...common, parentUuid: index === 0 ? null : `r${index - 1}`, type: 'user', message: { role: 'user', content: `Made-up task ${index}.` }, uuid: `p${index}`, timestamp: new Date(time).toISOString() },
      { ...common, parentUuid: `p${index}`, type: 'assistant', message: { id: `msg_axis_${index}`, role: 'assistant', model, content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 1000 + ((ago * 7919) % 50) * 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }, uuid: `r${index}`, timestamp: new Date(time + 1000).toISOString() },
    );
  }
  return lines.map((line) => `${JSON.stringify(line)}\n`).join('');
}

const size = (app: ElectronApplication, width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w ?? 0, h ?? 0), [width, height]);

function setZoom(instance: TestInstance, change: { zoom?: number; panelZoom?: { main: number } }): void {
  const file = path.join(instance.dataDir, 'settings.json');
  const { zoom: _zoom, panelZoom: _panelZoom, ...settings } = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  fs.writeFileSync(file, JSON.stringify({ ...settings, ...change }));
}

async function expectWholeChart(graph: Locator): Promise<void> {
  await expect
    .poll(() =>
      graph.evaluate((region) => {
        const problems: string[] = [];
        if (region.scrollWidth > region.clientWidth + 1) problems.push(`the block scrolls: ${region.scrollWidth} > ${region.clientWidth}`);
        const box = region.getBoundingClientRect();
        for (const element of region.querySelectorAll<HTMLElement>('*')) {
          if (element.children.length > 0 || (element.textContent ?? '').trim() === '' || getComputedStyle(element).visibility === 'hidden' || element.closest('select, .sr-only') !== null) continue;
          const rect = element.getBoundingClientRect();
          if (rect.width <= 1) continue;
          if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline') problems.push(`cut: ${element.textContent}`);
          if (rect.right > box.right + 1 || rect.left < box.left - 1) problems.push(`outside: ${element.textContent}`);
        }
        const ticks = [...region.querySelectorAll<HTMLElement>('[data-testid="tick"]')].map((tick) => tick.getBoundingClientRect());
        if (ticks.length < 2) problems.push(`only ${ticks.length} labels`);
        for (const [index, tick] of ticks.entries()) {
          const before = ticks[index - 1];
          if (before !== undefined && tick.left < before.right + 4) problems.push(`overlap at ${index}`);
        }
        const chart = region.querySelector('[data-testid="chart"]')?.getBoundingClientRect();
        const slots = [...region.querySelectorAll('[data-testid="slot"]')];
        const last = slots.at(-1)?.getBoundingClientRect();
        if (chart === undefined || last === undefined || last.right > chart.right + 1 || chart.right > box.right + 1) problems.push('the bars run past the right edge');
        return problems;
      }),
    )
    .toEqual([]);
}

test('the chart labels show whole with no overlap at each window width and zoom, the bars stay inside the block, a hover shows the full date, and the Activity block and the list sorts work', async () => {
  const instance = await createTestInstance();
  let harness: HarnessWindow | undefined;
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-app');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'sessions', 'app.jsonl'), path.join(project, '5e55a0f1-0000-4000-8000-000000000001.jsonl'));
    fs.writeFileSync(path.join(project, `${sessionId}.jsonl`), longTranscript(180));
    instance.build();
    harness = await launchWindow(instance, { HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const { app, page } = harness;
    await page.waitForURL(`http://127.0.0.1:${instance.port}/`);
    await size(app, 900, 1000);

    await page.getByTestId('top-module').getByRole('button', { name: /^Stats/ }).click();
    const stats = page.getByTestId('page');
    const graph = stats.getByRole('region', { name: 'Usage and Cost' });
    await choose(graph.getByRole('combobox', { name: 'Range' }), 'all');
    await choose(graph.getByRole('combobox', { name: 'Per' }), 'day');
    await expect.poll(() => graph.getByTestId('slot').count(), { timeout: 20000 }).toBeGreaterThanOrEqual(150);
    await expect(graph.getByTestId('bar')).not.toHaveCount(0);

    for (const width of [900, 1400, 2400]) {
      await size(app, width, 1000);
      await expectWholeChart(graph);
      await graph.screenshot({ path: path.join(repo, 'test-results', `stats-axis-all-${width}.png`) });
    }
    for (const [name, change, width] of [
      ['window-200', { zoom: 200 }, 2400],
      ['window-50', { zoom: 50 }, 900],
      ['main-200', { panelZoom: { main: 200 } }, 2400],
    ] as const) {
      setZoom(instance, change);
      await size(app, width, 1000);
      await page.waitForTimeout(500);
      await expectWholeChart(graph);
      await graph.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(repo, 'test-results', `stats-axis-zoom-${name}.png`) });
    }
    setZoom(instance, {});
    await size(app, 1400, 1000);

    await graph.getByTestId('slot').last().hover();
    await expect(graph.getByRole('tooltip')).toContainText(new Date().getFullYear().toString());
    await expect(graph.getByRole('tooltip')).toContainText('Total');

    await choose(graph.getByRole('combobox', { name: 'Range' }), '7d');
    await expect(graph.getByTestId('slot')).toHaveCount(7);
    await expectWholeChart(graph);
    await expect(graph.getByTestId('tick')).toHaveCount(7);
    await graph.screenshot({ path: path.join(repo, 'test-results', 'stats-axis-7d.png') });
    await choose(graph.getByRole('combobox', { name: 'Range' }), 'today');
    await expect(graph.getByTestId('slot')).toHaveCount(1);
    await expect(graph.getByTestId('tick')).toHaveCount(1);

    const activity = stats.getByRole('region', { name: 'Activity' });
    await expect(activity.getByRole('group', { name: 'Today' })).toBeVisible();
    await expect(activity).toContainText('Current streak');
    const cell = activity.locator('[data-testid="heat-cell"]:not([data-tokens="0"])').last();
    await cell.hover();
    await expect(activity.getByRole('tooltip')).toContainText(/tokens · \$\d+\.\d\d/);
    await activity.screenshot({ path: path.join(repo, 'test-results', 'stats-activity-hover.png') });

    await choose(graph.getByRole('combobox', { name: 'Range' }), 'all');
    const projects = stats.getByRole('table', { name: 'Projects' });
    await projects.getByRole('button', { name: 'Cost' }).click();
    await expect(projects.getByRole('columnheader', { name: /^Cost/ })).toHaveAttribute('aria-sort', 'descending');
    const saved = (): unknown => (JSON.parse(fs.readFileSync(path.join(instance.dataDir, 'settings.json'), 'utf8')) as { listSorts?: unknown }).listSorts;
    await expect.poll(saved).toEqual({ 'stats.projects': { by: 'cost', direction: 'desc' } });
    await stats.getByRole('region', { name: 'Totals' }).screenshot({ path: path.join(repo, 'test-results', 'stats-totals-cost.png') });
    await projects.getByRole('button', { name: 'Last used' }).click();
    await expect(projects.getByRole('columnheader', { name: /^Last used/ })).toHaveAttribute('aria-sort', 'descending');
    await stats.getByRole('region', { name: 'Totals' }).screenshot({ path: path.join(repo, 'test-results', 'stats-totals-last-used.png') });

    await page.reload();
    await expect(stats.getByRole('table', { name: 'Projects' }).getByRole('columnheader', { name: /^Last used/ })).toHaveAttribute('aria-sort', 'descending', { timeout: 15000 });
  } finally {
    await harness?.close();
    instance.dispose();
  }
});
