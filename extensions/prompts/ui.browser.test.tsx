import { useState } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import '../../ui/src/index.css';
import '../../ui/src/compact/pages2.css';
import type { PageProps, UiApi } from '@harness/extension-api';
import { type ListAnswer, type ListRequest, type Row, type shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

const total = 50_000;

const now = Date.now();

const rows: Row[] = Array.from({ length: total }, (_, index) => ({
  key: `r${index}`,
  place: index % 7 === 0 ? 'tab' : 'sent',
  text: index % 5 === 0 ? `Fix the build of part ${index}\n${'Then run the tests and check each log line. '.repeat(12)}` : `Fix the build of part ${index}`,
  sessionId: index % 7 === 0 ? null : `s${index % 300}`,
  uuid: `u${index}`,
  session: `Demo Session ${index % 300}`,
  listed: true,
  project: { path: `C:\\work\\demo-${index % 12}`, name: `demo-${index % 12}` },
  time: now - index * 60_000,
  first: index % 40 === 0,
}));

const answer = ({ filters, from, count }: ListRequest, all: readonly Row[]): ListAnswer => {
  const found = filters.text === '' ? all : all.filter((row) => row.text.includes(filters.text));
  return { version: 1, total: found.length, sent: found.length, drafts: 0, from, rows: found.slice(from, from + count), groups: [], projects: [] };
};

const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));

const noPeers: never[] = [];
const ownProjects = { home: (_device: string, project: { path: string; name: string }) => ({ ...project, here: false }), folders: () => [], list: () => [] };

const laptop = [{ deviceId: 'laptop', name: 'travel-laptop', online: true }];

function mount({ all = rows, width = 1000, theirs = null }: { all?: readonly Row[]; width?: number; theirs?: readonly Row[] | null } = {}) {
  const api = {
    name: 'prompts',
    useData: () => 0,
    usePeerDevices: () => (theirs === null ? noPeers : laptop),
    DeviceIcon: () => <span data-testid="device-badge" />,
    usePeerProjects: () => ownProjects,
    usePeerData: () => noPeers,
    DeviceLines: () => null,
    call: async (_action: string, input: ListRequest, on?: { device?: string | null }) => answer(input, on?.device === 'laptop' ? (theirs ?? []) : all),
    useSearchBox: () => () => {},
    useListSort: () => null,
    ProjectFilter: () => null,
    SortMenu: () => null,
    FilterMenu: () => null,
    Segments: () => null,
    usePhone: () => false,
    useSortEntries: () => noPeers,
    Icon: () => null,
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    GlyphWater: () => null,
  };
  const half = definition.setup(api as unknown as UiApi<typeof shared>);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  function Host() {
    const [state, setState] = useState<unknown>(null);
    return (
      <div style={{ width }} className="flex h-[900px] flex-col">
        <Page state={state} setState={setState} />
      </div>
    );
  }
  return render(<Host />);
}

test('the list of 50,000 Prompts keeps few rows in the page and draws each scroll step within a frame budget', async () => {
  await page.viewport(1200, 1000);
  const { getByTestId, getAllByTestId } = mount();
  await expect.poll(() => getAllByTestId('prompt-row').length).toBeGreaterThan(5);
  const list = getByTestId('prompt-list');
  let most = 0;
  const slowSteps = async (): Promise<number> => {
    list.scrollTop = 0;
    await frame();
    const steps: number[] = [];
    for (let step = 0; step < 120; step++) {
      const start = performance.now();
      list.scrollTop += 640;
      await frame();
      await frame();
      steps.push(performance.now() - start);
      most = Math.max(most, list.querySelectorAll('[data-testid="prompt-row"], [data-testid="prompt-placeholder"]').length);
    }
    return steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.95)] ?? 0;
  };
  let p95 = Infinity;
  for (let round = 0; round < 4 && p95 >= 100; round++) p95 = Math.min(p95, await slowSteps());
  list.scrollTop = list.scrollHeight;
  await expect.poll(() => getAllByTestId('prompt-row').some((element) => element.dataset['key'] === `r${total - 1}`)).toBe(true);
  expect(most).toBeLessThan(60);
  expect(p95).toBeLessThan(100);
}, 120_000);

const inView = (list: HTMLElement): number => {
  const box = list.getBoundingClientRect();
  return [...list.querySelectorAll<HTMLElement>('[data-testid="prompt-row"]')].filter((row) => {
    const place = row.getBoundingClientRect();
    return place.bottom > box.top && place.top < box.bottom;
  }).length;
};

test('a filter text with no match and then an empty filter box show the rows at the top of the list again', async () => {
  await page.viewport(1200, 1000);
  const { getByTestId, queryAllByTestId } = mount();
  await expect.poll(() => queryAllByTestId('prompt-row').length).toBeGreaterThan(5);
  getByTestId('prompt-list').scrollTop = 20_000;
  await expect.poll(() => queryAllByTestId('prompt-row').some((element) => element.dataset['key'] === 'r270')).toBe(true);
  await page.getByRole('searchbox').fill('no such words');
  await expect.poll(() => queryAllByTestId('no-prompts').length).toBe(1);
  await page.getByRole('searchbox').fill('');
  await expect.poll(() => queryAllByTestId('prompt-list').length).toBe(1);
  await expect.poll(() => inView(getByTestId('prompt-list'))).toBeGreaterThan(5);
});

test('a new filter text shows the new list from its top, also when the list was scrolled down', async () => {
  await page.viewport(1200, 1000);
  const { getByTestId, queryAllByTestId } = mount();
  await expect.poll(() => queryAllByTestId('prompt-row').length).toBeGreaterThan(5);
  getByTestId('prompt-list').scrollTop = 20_000;
  await expect.poll(() => queryAllByTestId('prompt-row').some((element) => element.dataset['key'] === 'r270')).toBe(true);
  await page.getByRole('searchbox').fill('part 1');
  await expect.poll(() => queryAllByTestId('prompt-row').some((element) => element.dataset['key'] === 'r10')).toBe(true);
  expect(getByTestId('prompt-list').scrollTop).toBe(0);
});

test('a one-line text that wraps past two lines in a narrow page has More, and More shows all of it', async () => {
  await page.viewport(1200, 1000);
  const long = rows.slice(0, 3).map((row, index) => ({ ...row, text: `Fix the made-up build ${index} ${'and check the log '.repeat(9)}`.trim() }));
  const { queryAllByTestId } = mount({ all: long, width: 380 });
  await expect.poll(() => queryAllByTestId('prompt-row').length).toBe(3);
  const row = page.getByTestId('prompt-row').first();
  const text = queryAllByTestId('prompt-text')[0] as HTMLElement;
  expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
  await row.getByRole('button', { name: 'More' }).click();
  await expect.poll(() => text.scrollHeight <= text.clientHeight).toBe(true);
  await expect.element(row.getByRole('button', { name: 'Less' })).toBeVisible();
});

test('the Prompts of two PCs load part by part in one order, also after a jump to the end', async () => {
  await page.viewport(1200, 1000);
  const mine = rows.slice(0, 1400);
  const theirs = rows.slice(0, 900).map((row, index) => ({ ...row, key: `t${index}`, time: (row.time ?? 0) - 30_000 }));
  const { getByTestId, getAllByTestId } = mount({ all: mine, theirs });
  await expect.poll(() => getByTestId('count-line').textContent).toContain('2,300');
  await expect.poll(() => getAllByTestId('prompt-row').slice(0, 3).map((row) => row.getAttribute('data-key'))).toEqual(['r0', 'laptop t0', 'r1']);
  expect(getAllByTestId('prompt-row')[1]?.querySelector('[data-testid="device-badge"]')).not.toBeNull();
  const list = getByTestId('prompt-list');
  list.scrollTop = 600 * 76;
  await expect.poll(() => getAllByTestId('prompt-row').map((row) => row.getAttribute('data-key'))).toEqual(expect.arrayContaining(['r300', 'laptop t300', 'r301']));
  list.scrollTop = list.scrollHeight;
  await expect.poll(() => getAllByTestId('prompt-row').at(-1)?.getAttribute('data-key'), { timeout: 5000 }).toBe('r1399');
  expect(list.querySelectorAll('[data-testid="prompt-placeholder"]')).toHaveLength(0);
});
