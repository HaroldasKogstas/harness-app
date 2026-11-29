import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { defineUi, z, type PaneProps } from '@harness/extension-api';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
import { createExtensionLink, ExtensionMenu, loadExtensions, ModulePlace, PageButtons, PaneFrame, noSettings, StatusLine, type ExtensionLink, type UiExtensionEntry } from './extensions.tsx';
import { NewSessionPage } from './NewSessionPage.tsx';

const sample: UiExtensionEntry = { name: 'sample', load: () => import('../../test/extensions/sample/ui.tsx') };
const broken: UiExtensionEntry = { name: 'broken', load: () => import('../../test/extensions/broken/ui.tsx') };

const link: ExtensionLink = {
  call: async () => undefined,
  watch(_extension, _data, _sessionId, listener) {
    queueMicrotask(() => act(() => listener({ value: 7 })));
    return () => {};
  },
  receive() {},
  fail() {},
  resync() {},
};

afterEach(cleanup);

function load(off: string[] = [], dataLink = link) {
  const opened: string[] = [];
  const problems: string[] = [];
  const extensions = loadExtensions([sample, broken], { off, link: dataLink, openPage: (id) => opened.push(id), openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: (problem) => problems.push(problem) });
  return { extensions, opened, problems };
}

test('a command has a slash name, a Session menu item, or a key row, and the core and other Extensions run it by its full name', async () => {
  const { extensions: loading, opened, problems } = load();
  const extensions = await loading;

  expect(extensions.commands).toEqual([
    {
      name: 'sample.open',
      extension: 'sample',
      title: 'Open the sample page',
      slash: 'sample',
      sessionMenu: true,
      keys: { keys: ['Ctrl+Alt+K'], context: 'Whole window' },
    },
    { name: 'broken.open-sample', extension: 'broken', title: 'Open the sample page from another Extension' },
    { name: 'broken.throw', extension: 'broken', title: 'Throw' },
  ]);
  expect(await extensions.runCommand('sample.open')).toBe(true);
  expect(await extensions.runCommand('broken.open-sample')).toBe(true);
  expect(opened).toEqual(['sample.main', 'sample.main']);
  expect(await extensions.runCommand('open')).toBe(false);
  expect(await extensions.runCommand('broken.throw')).toBe(true);
  expect(problems).toEqual(['The command broken.throw failed: The broken command fails.']);
});

test('the commands of an Extension that is off are not there, and a run of one does nothing', async () => {
  const { extensions: loading, opened } = load(['sample']);
  const extensions = await loading;

  expect(extensions.commands.map((command) => command.name)).toEqual(['broken.open-sample', 'broken.throw']);
  expect(await extensions.runCommand('sample.open')).toBe(false);
  expect(await extensions.runCommand('broken.open-sample')).toBe(true);
  expect(opened).toEqual([]);
});

test('a Module shows in the summary area of the New Session page', async () => {
  const extensions = await load().extensions;

  render(<NewSessionPage summary={<ModulePlace extensions={extensions} place="new-session" sessionId={null} />} />);

  const module = within(screen.getByTestId('summary-area')).getByRole('region', { name: 'Sample summary' });
  expect(await within(module).findByText('7')).toBeTruthy();
});

test('a page button shows its count only while the count is above 0', async () => {
  for (const [value, shown] of [
    [3, '3'],
    [0, null],
  ] as const) {
    const counting: ExtensionLink = { ...link, watch: (_extension, _data, _sessionId, listener) => (queueMicrotask(() => act(() => listener({ value }))), () => {}) };
    const extensions = await load([], counting).extensions;
    render(<PageButtons extensions={extensions} open={null} onOpen={() => {}} onSession={() => {}} />);
    await act(async () => {});
    expect(screen.getByRole('button', { name: /^Sample/ }).querySelector('.count')?.textContent ?? null).toBe(shown);
    cleanup();
  }
});

test('an Extension opens a Session through the core action, with a new Tab and a place in the Session', async () => {
  const asked: unknown[] = [];
  const opener = { name: 'opener', load: async () => ({ default: defineUi({}, (api) => ({ commands: [{ name: 'go', title: 'Go', run: () => api.openSession('session-a', { newTab: true, at: 'line-1' }) }, { name: 'here', title: 'Here', run: () => api.openNewSessionPage({ folder: 'C:/work/demo', text: 'Hello' }) }] })) }) };
  const extensions = await loadExtensions([opener], { off: [], link, openPage: () => {}, openSession: (...args) => asked.push(args), openSessionMenu: () => {}, openNewSessionPage: (options) => asked.push(options), fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  expect(await extensions.runCommand('opener.go')).toBe(true);
  expect(asked).toEqual([['session-a', { newTab: true, at: 'line-1' }]]);
  expect(await extensions.runCommand('opener.here')).toBe(true);
  expect(asked.at(-1)).toEqual({ folder: 'C:/work/demo', text: 'Hello' });
});

test('an Extension adds an @path mention to the Draft of a Session through the core call', async () => {
  const asked: unknown[] = [];
  const attacher = { name: 'attacher', load: async () => ({ default: defineUi({}, (api) => ({ commands: [{ name: 'go', title: 'Go', run: () => api.attachMention('session-a', 'C:/work/demo/src/main.ts') }] })) }) };
  const extensions = await loadExtensions([attacher], { off: [], link, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: (...args) => asked.push(args), openPathMenu: () => {}, report: () => {} });
  expect(await extensions.runCommand('attacher.go')).toBe(true);
  expect(asked).toEqual([['session-a', 'C:/work/demo/src/main.ts']]);
});

test('an Extension reads its own settings with their defaults, a bad value reads as its default and gives an issue, setSetting writes through the core, and its settings section is listed', async () => {
  const listeners = new Set<() => void>();
  let values: Record<string, Record<string, unknown>> = { fees: { fee: 20, rate: 'fast' } };
  const writes: unknown[] = [];
  const settings = {
    get: () => values,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (...args: unknown[]) => void writes.push(args),
  };
  const opened: string[] = [];
  const fees: UiExtensionEntry = {
    name: 'fees',
    load: async () => ({
      default: defineUi({ settings: { fee: z.number().positive().optional(), rate: z.enum(['slow', 'fast']).default('slow') } }, (api) => ({
        modules: [{ id: 'fee', place: 'sidebar', title: 'Fee', component: () => <p data-testid="fee">{`${api.useSetting('fee') ?? 'empty'} ${api.useSetting('rate')}`}</p> }],
        settings: { title: 'Fees', names: ['Monthly fee', 'Rate'], component: () => <button type="button" onClick={() => api.setSetting('fee', undefined)}>Clear the fee</button> },
        commands: [{ name: 'open', title: 'Open the fee settings', run: () => api.openSettings('fees') }],
      })),
    }),
  };
  const extensions = await loadExtensions([fees], { off: [], link, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings, openSettings: (section) => void opened.push(section), runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });

  render(<ModulePlace extensions={extensions} place="sidebar" sessionId={null} />);
  expect(screen.getByTestId('fee').textContent).toBe('20 fast');
  expect(extensions.settingIssues(values)).toEqual([]);

  values = { fees: { fee: -3 } };
  act(() => listeners.forEach((listener) => listener()));
  expect(screen.getByTestId('fee').textContent).toBe('empty slow');
  expect(extensions.settingIssues(values)).toEqual([expect.stringMatching(/^extensionSettings\.fees\.fee: /)]);

  expect(extensions.settingsSections.map(({ id, title, names }) => ({ id, title, names }))).toEqual([{ id: 'fees', title: 'Fees', names: ['Monthly fee', 'Rate'] }]);
  const Section = extensions.settingsSections[0]?.component as () => React.JSX.Element;
  render(<Section />);
  screen.getByRole('button', { name: 'Clear the fee' }).click();
  expect(writes).toEqual([['fees', 'fee', undefined]]);
  await extensions.runCommand('fees.open');
  expect(opened).toEqual(['fees']);
});

test('a pane frame shows the pane of an Extension with its state, passes fill, close, and state changes on, takes the focus when asked, and Esc moves the focus out', () => {
  const onChange = vi.fn();
  const onLeave = vi.fn();
  const Pane = ({ state, setState, onFill, onClose }: PaneProps) => (
    <div>
      <p data-testid="pane-state">{JSON.stringify(state)}</p>
      <button type="button" onClick={() => setState({ diff: 'p2' })}>
        Pick
      </button>
      <button type="button" onClick={() => onFill(true)}>
        Fill
      </button>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  );
  const pane = { id: 'diff-review.diff', title: 'Diff', extension: 'diff-review', component: Pane };
  const { rerender } = render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PaneFrame pane={pane} sessionId="s1" state={{ diff: 'session' }} width={500} fill={false} focus={0} onChange={onChange} onLeave={onLeave} />
    </KeyMap>,
  );
  expect(screen.getByTestId('pane-state').textContent).toBe('{"diff":"session"}');
  expect(screen.getByRole('region', { name: 'Diff' }).style.width).toBe('500px');
  fireEvent.click(screen.getByRole('button', { name: 'Pick' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onChange.mock.calls).toEqual([[{ state: { diff: 'p2' } }], [{ fill: true }], [{ pane: null }]]);

  onChange.mockClear();
  const edge = screen.getByRole('separator', { name: 'Width of the Diff pane' });
  for (const to of [-400, 1400]) {
    fireEvent.pointerDown(edge, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: to, pointerId: 1 });
    fireEvent.pointerUp(edge, { clientX: to, pointerId: 1 });
  }
  fireEvent.doubleClick(edge);
  expect(onChange.mock.calls).toEqual([[{ width: 1200 }], [{ width: 280 }], [{ width: null }]]);

  rerender(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PaneFrame pane={pane} sessionId="s1" state={{ diff: 'session' }} width={500} fill={false} focus={1} onChange={onChange} onLeave={onLeave} />
    </KeyMap>,
  );
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Diff' }));
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(onLeave).toHaveBeenCalledTimes(1);
});

test('a Module whose data read fails shows the error with Try again, comes back by itself at the next good read, and starts fresh for another Session', async () => {
  const sent: ClientMessage[] = [];
  const live = createExtensionLink((message) => void sent.push(message));
  const watches = (sessionId: string) => sent.flatMap((message) => (message.type === 'ext-watch' && message.sessionId === sessionId && !sent.some((other) => other.type === 'ext-unwatch' && other.watch === message.watch) ? [message.watch] : []));
  const deliver = (sessionId: string, update: { value?: unknown; error?: string }) => act(() => watches(sessionId).forEach((watch) => live.receive({ type: 'ext-data', watch, ...update })));
  const counter: UiExtensionEntry = {
    name: 'counter',
    load: async () => ({
      default: defineUi({ data: { count: { scope: 'session', schema: z.number() } } }, (api) => ({
        modules: [
          {
            id: 'count',
            place: 'status-line',
            title: 'Count',
            component: ({ sessionId }) => {
              const [open, setOpen] = useState(false);
              return (
                <button type="button" onClick={() => setOpen(true)}>
                  {`${String(api.useData('count', sessionId))} ${open ? 'open' : 'shut'}`}
                </button>
              );
            },
          },
        ],
      })),
    }),
  };
  const extensions = await loadExtensions([counter], { off: [], link: live, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  const view = render(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="a" />);
  deliver('a', { error: 'The read failed.' });
  expect(screen.getByRole('alert').textContent).toBe('The Extension counter has an error: The read failed.');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  deliver('a', { value: 3 });
  deliver('a', { value: 3 });
  expect(screen.getByRole('button', { name: '3 shut' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '3 shut' }));
  expect(screen.getByRole('button', { name: '3 open' })).toBeTruthy();
  deliver('a', { error: 'The read failed.' });
  view.rerender(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="b" />);
  deliver('b', { value: 5 });
  expect(screen.getByRole('button', { name: '5 shut' })).toBeTruthy();
});

test('a change of the Session keeps the values of the old Session until the new ones are there, with no wait, and a Session of another Tab group is ready at once', async () => {
  const sent: ClientMessage[] = [];
  const live = createExtensionLink((message) => void sent.push(message));
  const watchOf = (sessionId: string) => sent.findLast((message) => message.type === 'ext-watch' && message.sessionId === sessionId);
  const deliver = (sessionId: string, value: number) => act(() => live.receive({ type: 'ext-data', watch: (watchOf(sessionId) as { watch: number }).watch, value }));
  const counter: UiExtensionEntry = {
    name: 'counter',
    load: async () => ({
      default: defineUi({ data: { count: { scope: 'session', schema: z.number() } } }, (api) => ({
        modules: [{ id: 'count', place: 'status-line', title: 'Count', component: ({ sessionId }) => <p>{`${sessionId ?? '-'}: ${api.useData('count', sessionId) ?? 'wait'}`}</p> }],
      })),
    }),
  };
  const extensions = await loadExtensions([counter], { off: [], link: live, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  const view = render(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="a" />);
  act(() => live.hold?.(['a', 'c']));
  deliver('a', 3);
  deliver('c', 9);
  expect(screen.getByText('a: 3')).toBeTruthy();

  view.rerender(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="b" />);
  expect(screen.getByText('a: 3')).toBeTruthy();
  deliver('b', 5);
  expect(screen.getByText('b: 5')).toBeTruthy();

  view.rerender(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="c" />);
  expect(screen.getByText('c: 9')).toBeTruthy();
});

test('an Extension opens a page with a state in a new Tab, and a Terminal Tab in a folder, through the core', async () => {
  const asked: unknown[] = [];
  const opener = { name: 'opener', load: async () => ({ default: defineUi({}, (api) => ({ commands: [{ name: 'page', title: 'Page', run: () => api.openPage('opener.main', { state: { repo: 'c:/work' }, newTab: true }) }, { name: 'console', title: 'Console', run: () => api.openTerminalTab('C:/work', { newTab: false }) }] })) }) };
  const extensions = await loadExtensions([opener], { off: [], link, openPage: (...args) => asked.push(['page', ...args]), openTerminalTab: (...args) => asked.push(['terminal', ...args]), openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  await extensions.runCommand('opener.page');
  await extensions.runCommand('opener.console');
  expect(asked).toEqual([
    ['page', 'opener.main', { state: { repo: 'c:/work' }, newTab: true }],
    ['terminal', 'C:/work', { newTab: false }],
  ]);
});

test('an Extension opens a menu at the pointer: an item runs and closes the menu, an off item gives its reason, a submenu opens, a key hint shows, and a failed run shows its error', async () => {
  const run = vi.fn();
  let open: () => void = () => {};
  const menuMaker = {
    name: 'menus',
    load: async () => ({
      default: defineUi({}, (api) => {
        open = () =>
          api.openMenu({
            label: 'Commit menu',
            at: { x: 10, y: 10 },
            groups: [
              [
                { id: 'copy', label: 'Copy commit ID', hint: 'menu', run },
                { id: 'reset', label: 'Reset', off: 'Comes later' },
              ],
              [{ id: 'more', label: 'More', items: [{ id: 'fail', label: 'Fail', run: async () => Promise.reject(new Error('git said no')) }] }],
              [],
            ],
          });
        return {};
      }),
    }),
  };
  await loadExtensions([menuMaker], { off: [], link, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ExtensionMenu />
    </KeyMap>,
  );
  expect(screen.queryByRole('menu')).toBeNull();

  act(() => open());
  const menu = screen.getByRole('menu', { name: 'Commit menu' });
  expect(within(menu).getAllByRole('separator')).toHaveLength(1);
  expect(within(menu).getByRole('menuitem', { name: /Copy commit ID/ }).querySelector('kbd')?.textContent).toBe('Shift+F10');
  expect(within(menu).getByRole('menuitem', { name: 'Reset' }).getAttribute('title')).toBe('Comes later');
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Reset' }));
  expect(screen.getByRole('menu')).toBeTruthy();

  fireEvent.click(within(menu).getByRole('menuitem', { name: 'More' }));
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Fail' }));
  expect(await within(menu).findByRole('alert')).toHaveProperty('textContent', 'git said no');

  fireEvent.click(within(menu).getByRole('menuitem', { name: /Copy commit ID/ }));
  expect(run).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu')).toBeNull();
});
