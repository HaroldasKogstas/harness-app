import type { AccountStatus, EngineFacts } from '@harness/protocol/launch';
import type { AutostartState } from '@harness/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ApplyResult, BuildRow, BuildsView } from '@harness/protocol/builds';
import { keyMap, type KeyRow } from '@harness/protocol/keys';
import { defaultSettings, pageSettings, type PageSettings } from '@harness/protocol/settings';
import { stamp } from '@harness/protocol/when';
import { createPhoneScreen, PhoneScreenPart } from './compact/screen.tsx';
import { KeyMap, PagePart } from './keys.tsx';
import { SettingsPage } from './SettingsPage.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const defaults = pageSettings(defaultSettings);
const extensionRow: KeyRow = { action: 'sample.open', title: 'Open the sample page', keys: ['Ctrl+Alt+K'], context: 'Whole window', terminal: 'program', extension: 'sample' };

const feeSection = { id: 'fees', extension: 'fees', title: 'Fees', names: ['Monthly fee'], component: () => <p>The fee section</p> };

const builtIn = [
  { name: 'session-rail', server: true, loaded: true, about: { title: 'Session details', adds: 'The details in the rail.' } },
  { name: 'status-line', server: false, loaded: false },
];

const noBuilds: BuildsView = { builds: [], last: null, running: null };

const engineFacts: EngineFacts = { version: '2.1.316', account: { email: 'someone@example.test', organization: 'Made-up Org', plan: 'max' }, model: 'opus', effort: 'xhigh', permissionMode: 'auto', defaultShell: 'bash' };
const signedIn: AccountStatus = { signedIn: true, email: 'someone@example.test', organization: 'Made-up Org', plan: 'max', error: null };

function setup(settings: Partial<PageSettings> = {}, section: string | null = null, builds: BuildsView = noBuilds, engine: EngineFacts | null = engineFacts, general: { autostart: AutostartState | null; riderFound: string | null } = { autostart: 'on', riderFound: 'C:\\Program Files\\JetBrains\\JetBrains Rider 2026.2\\bin\\rider64.exe' }, account: AccountStatus | null = signedIn) {
  const onAccountRead = vi.fn();
  const onChange = vi.fn();
  const onDialog = vi.fn();
  const onAutostart = vi.fn();
  const onPickRider = vi.fn();
  const onApply = vi.fn();
  const onRollBack = vi.fn();
  const onRestart = vi.fn();
  const onRebuildIndex = vi.fn();
  const onUpdate = vi.fn();
  const onUpdateCheck = vi.fn();
  function Host() {
    const [open, setOpen] = useState(section);
    return (
      <KeyMap rows={[...keyMap, extensionRow]} runCommand={() => {}}>
        <PagePart>
          <SettingsPage settings={{ ...defaults, ...settings }} rows={[...keyMap, extensionRow]} builds={builds} extensionSections={[feeSection]} section={open} onSection={setOpen} onChange={onChange} onApply={onApply} onRollBack={onRollBack} onUpdate={onUpdate} onUpdateCheck={onUpdateCheck} builtIn={builtIn} onRestart={onRestart} onRebuildIndex={onRebuildIndex} engine={engine} account={account} onAccountRead={onAccountRead} onDialog={onDialog} general={{ autostart: general.autostart, onAutostart, riderFound: general.riderFound, onPickRider }} />
        </PagePart>
      </KeyMap>
    );
  }
  render(<Host />);
  return { onChange, onApply, onRollBack, onDialog, onAutostart, onPickRider, onRestart, onRebuildIndex, onUpdate, onUpdateCheck, onAccountRead };
}

const sections = (): string[] => within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('button').map((button) => button.textContent ?? '');
const rowNames = (): Array<string | null> => [...document.querySelectorAll('.settings-body [data-changed]')].map((group) => group.getAttribute('aria-label'));
const value = (name: string): string | null => screen.getByRole('combobox', { name }).getAttribute('data-value');
const on = (name: string): boolean => (screen.getByRole('switch', { name }) as HTMLInputElement).checked;
const choose = (name: string, choice: string): void => {
  fireEvent.click(screen.getByRole('combobox', { name }));
  fireEvent.click(screen.getAllByRole('option').find((option) => option.getAttribute('data-value') === choice) ?? document.body);
};
const optionsOf = (name: string): string[] => {
  fireEvent.click(screen.getByRole('combobox', { name }));
  const options = screen.getAllByRole('option').map((option) => option.textContent ?? '');
  fireEvent.click(screen.getByRole('combobox', { name }));
  return options;
};

test('the sections are in the order of the Sections table, and the Sidebar section shows each Sidebar setting with its default and no changed mark', () => {
  setup({}, 'sidebar');

  expect(sections()).toEqual(['General', 'Visuals', 'Colors', 'Chat', 'New Session', 'Prompt templates', 'Keep going, Keep warm', 'Admin mode', 'Sidebar', 'Status line and rail', 'Search', 'Fees', 'Devices', 'Windows', 'Keys', 'Extensions', 'Updates', 'Claude Code']);
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Sidebar');
  expect([value('Grouping'), value('Session sort'), value('Session sort direction'), value('Project sort'), value('Sessions per Project')]).toEqual(['project', 'activity', 'desc', 'name', '5']);
  expect(optionsOf('Session sort direction')).toEqual(['Newest first', 'Oldest first']);
  expect(optionsOf('Sessions per Project')).toHaveLength(51);
  expect(['Origin', 'Last activity', 'Project', 'Worktree', 'Created', 'Device', 'Imported'].map(on)).toEqual([true, true, false, true, false, false, true]);
  expect(on('Show archived')).toBe(false);
  expect(screen.queryAllByRole('button', { name: /^Reset/ })).toHaveLength(0);
  expect(screen.queryByText(/Port|Pipe name|Claude folder|Idle Engine|Reduced motion/)).toBeNull();
});

test('a link to a part of a section opens the section that holds it, and Settings open again at the last section', () => {
  for (const [part, section] of [['builds', 'Updates'], ['keep-warm', 'Keep going, Keep warm'], ['subagents', 'New Session'], ['animations', 'Visuals'], ['terminal', 'General'], ['keys', 'Keys']] as const) {
    setup({}, part);
    expect([part, screen.getByRole('heading', { level: 2 }).textContent]).toEqual([part, section]);
    cleanup();
  }
  setup();
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Keys');
});

test('a change sends the new value, a new Session sort starts at its first direction, and the Project flair follows the grouping until you set it', () => {
  const { onChange } = setup({ grouping: 'none' }, 'sidebar');

  choose('Sessions per Project', 'all');
  choose('Sessions per Project', '12');
  choose('Session sort', 'name');
  choose('Session sort', 'length');
  choose('Session sort direction', 'asc');
  fireEvent.click(screen.getByRole('switch', { name: 'Show archived' }));
  expect(on('Project')).toBe(true);
  expect((screen.getByRole('combobox', { name: 'Project sort' }) as HTMLSelectElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: 'Project' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Device' }));

  expect(onChange.mock.calls).toEqual([
    ['sessionsPerProject', 'all'],
    ['sessionsPerProject', 12],
    ['sessionSort', { by: 'name', direction: 'asc' }],
    ['sessionSort', { by: 'length', direction: 'desc' }],
    ['sessionSort', { by: 'activity', direction: 'asc' }],
    ['showArchived', true],
    ['flairs', { project: false }],
    ['flairs', { device: true }],
  ]);
});

test('each changed value has a mark and a Reset, and a Reset sends the key with no value', () => {
  const { onChange } = setup({ sessionsPerProject: 12, flairs: { device: true, origin: false }, sessionSort: { by: 'name', direction: 'asc' } }, 'sidebar');

  expect(optionsOf('Session sort direction')).toEqual(['A to Z', 'Z to A']);
  expect(screen.getAllByRole('button', { name: /^Reset/ }).map((button) => button.getAttribute('aria-label'))).toEqual(['Reset Session sort', 'Reset Sessions per Project', 'Reset Origin', 'Reset Device']);
  expect(screen.getByRole('group', { name: 'Sessions per Project' }).getAttribute('data-changed')).toBe('true');
  expect(screen.getByRole('group', { name: 'Grouping' }).getAttribute('data-changed')).toBe('false');

  fireEvent.click(screen.getByRole('button', { name: 'Reset Sessions per Project' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset Device' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset Session sort' }));

  expect(onChange.mock.calls).toEqual([
    ['sessionsPerProject', undefined],
    ['flairs', { origin: false }],
    ['sessionSort', undefined],
  ]);
});

test('the Chat section shows the Activity phrases one per line; an edit sends the trimmed lines, an empty area sends no phrases, and Reset removes the key, with Undo', () => {
  const { onChange } = setup({}, 'chat');
  const area = screen.getByRole('textbox', { name: 'Activity phrases' }) as HTMLTextAreaElement;
  expect(area.value.split('\n')).toEqual(defaultSettings.activityPhrases);
  expect(screen.queryByRole('button', { name: 'Reset Activity phrases' })).toBeNull();

  fireEvent.change(area, { target: { value: ' Baking \n\nBrewing\n' } });
  fireEvent.change(area, { target: { value: '' } });
  expect(onChange.mock.calls).toEqual([
    ['activityPhrases', ['Baking', 'Brewing']],
    ['activityPhrases', []],
  ]);
  cleanup();

  const changed = setup({ activityPhrases: ['Baking'] }, 'chat');
  expect((screen.getByRole('textbox', { name: 'Activity phrases' }) as HTMLTextAreaElement).value).toBe('Baking');
  expect(screen.getByRole('group', { name: 'Activity phrases' }).getAttribute('data-changed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Reset Activity phrases' }));
  expect(changed.onChange).toHaveBeenCalledWith('activityPhrases', undefined);
});

test('a text box of the Settings page keeps the typed text while the stored value has not come back yet, so the caret does not jump to the end', () => {
  setup({}, 'chat');
  const phrases = screen.getByRole('textbox', { name: 'Activity phrases' }) as HTMLTextAreaElement;
  const typed = `Bx${phrases.value}`;
  fireEvent.focus(phrases);
  fireEvent.change(phrases, { target: { value: typed } });
  expect(phrases.value).toBe(typed);
  cleanup();

  setup({}, 'keep-going');
  const prompt = screen.getByRole('textbox', { name: 'Keep-going Prompt' }) as HTMLTextAreaElement;
  fireEvent.focus(prompt);
  fireEvent.change(prompt, { target: { value: `A${prompt.value}` } });
  expect(prompt.value).toBe(`A${defaultSettings.keepGoingPrompt}`);
});

test('the Chat section has Default Transcript view, Prose width, and Spell check, and the General section has Default shell', () => {
  const { onChange } = setup({ spellCheck: false });

  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  expect([value('Default Transcript view'), value('Prose width'), on('Spell check')]).toEqual(['normal', 'text', false]);
  expect(optionsOf('Default Transcript view')).toEqual(['Normal', 'Thinking', 'Verbose']);
  expect(optionsOf('Prose width')).toEqual(['About 100 letters', 'Full']);
  choose('Prose width', 'full');

  fireEvent.click(screen.getByRole('button', { name: 'General' }));
  expect(value('Default shell')).toBe('powershell');
  expect(optionsOf('Default shell')).toEqual(['Windows PowerShell', 'Git Bash', 'Command Prompt']);
  choose('Default shell', 'git-bash');

  expect(onChange.mock.calls).toEqual([
    ['proseWidth', 'full'],
    ['defaultShell', 'git-bash'],
  ]);
});

test('the New Session section picks the default model, effort, and permission mode from a list in the style of the app, and says when a value does not fit now', () => {
  const onChange = vi.fn();
  const models = { top: [{ id: 'claude-opus-5-5', name: 'Opus 5.5', note: '' }], more: [{ id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: '' }], resolve: {} };
  const page = (settings: Partial<PageSettings>) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PagePart>
        <SettingsPage settings={{ ...defaults, ...settings }} rows={keyMap} builds={noBuilds} extensionSections={[]} section="new-session" onSection={() => {}} onChange={onChange} onApply={() => {}} onRollBack={() => {}} general={{ autostart: 'on', onAutostart: () => {}, riderFound: null, onPickRider: () => {}, models }} />
      </PagePart>
    </KeyMap>
  );
  const { rerender } = render(page({}));

  expect(['Default model', 'Default effort', 'Default permission mode'].map((name) => screen.getByRole('combobox', { name }).textContent)).toEqual(['Last used', 'Last used', 'Last used']);
  fireEvent.click(screen.getByRole('combobox', { name: 'Default model' }));
  expect(within(screen.getByRole('listbox', { name: 'Default model choices' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Claude Code setting', 'Last used', 'Opus 5.5', 'Haiku 5.5']);
  fireEvent.click(screen.getByRole('option', { name: 'Haiku 5.5' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Default effort' }));
  expect(within(screen.getByRole('listbox', { name: 'Default effort choices' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Claude Code setting', 'Last used', 'low', 'medium', 'high', 'xhigh', 'max']);
  fireEvent.click(screen.getByRole('option', { name: 'high' }));
  expect(onChange.mock.calls).toEqual([
    ['defaultModel', 'claude-haiku-5-5'],
    ['defaultEffort', 'high'],
  ]);
  expect(screen.queryByRole('note')).toBeNull();

  rerender(page({ defaultModel: 'claude-opus-4-1' }));
  const row = screen.getByRole('group', { name: 'Default model' });
  expect(within(row).getByRole('combobox', { name: 'Default model' }).textContent).toBe('claude-opus-4-1');
  expect(within(row).getByRole('note').textContent).toBe('Not available now. New Sessions use the next level.');
  expect(row.dataset.changed).toBe('true');
});

test('the filter box finds a setting by its name in all sections, and Ctrl+F on the page focuses it', () => {
  setup();
  const filter = screen.getByRole('searchbox', { name: 'Filter settings' });

  fireEvent.keyDown(screen.getByTestId('page'), { code: 'KeyF', ctrlKey: true });
  expect(document.activeElement).toBe(filter);

  fireEvent.change(filter, { target: { value: 'SORT' } });
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['General', 'Sidebar']);
  expect(rowNames()).toEqual(['List sorts', 'Session sort', 'Project sort']);

  fireEvent.change(filter, { target: { value: 'spell' } });
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Chat']);
  expect(rowNames()).toEqual(['Spell check']);

  for (const [query, ...sections] of [['text size', 'General'], ['login', 'General', 'Claude Code'], ['dark', 'Colors'], ['motion', 'Visuals'], ['language', 'Chat'], ['cache', 'Keep going, Keep warm'], ['phone', 'Devices'], ['hotkey', 'Keys'], ['builds', 'Updates'], ['roll back', 'Updates'], ['windows', 'Windows', 'General'], ['hue', 'Colors'], ['sign out', 'Claude Code'], ['session details', 'Extensions'], ['last closed tab', 'Keys'], ['scrollbars', 'Visuals'], ['image zoom', 'Chat']] as const) {
    fireEvent.change(filter, { target: { value: query } });
    expect([query, ...screen.queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)]).toEqual([query, ...sections]);
  }
  for (const [query, ...names] of [['opus', 'Default model', 'Model for Session names'], ['plan mode', 'Default permission mode'], ['powershell', 'Default shell'], ['start with windows', 'Autostart'], ['sidebar sort', 'Session sort', 'Project sort'], ['visuals videos fit', 'Thinking video fit'], ['wheel', 'Panel zooms', 'Picture zoom speed']] as const) {
    fireEvent.change(filter, { target: { value: query } });
    expect([query, ...rowNames()]).toEqual([query, ...names]);
  }

  fireEvent.change(filter, { target: { value: 'no such setting' } });
  expect(screen.getByText('No setting matches "no such setting".')).toBeTruthy();
});

test('the Keys section shows the key map, read-only, by context, with the "In a Terminal" column, the rows of Extensions, and the mouse rows', () => {
  setup({}, 'keys');

  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Keys');
  const whole = screen.getByRole('table', { name: 'Whole window' });
  const rowText = (table: HTMLElement, key: string): string[] =>
    within(table)
      .getAllByRole('row')
      .filter((row) => row.querySelector('td')?.textContent === key)
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent).join(' | '));
  expect(rowText(whole, 'Ctrl+Alt+S')).toEqual(['Ctrl+Alt+S | The Settings page | The same']);
  expect(rowText(whole, 'Ctrl+W')).toEqual(['Ctrl+W | Close the Tab | Goes to the program']);
  expect(rowText(whole, 'Ctrl+F4')).toEqual(['Ctrl+F4 | Close the Tab | Close that Terminal']);
  expect(rowText(whole, 'Ctrl+Alt+K')).toEqual(['Ctrl+Alt+K | Open the sample page | Goes to the program']);
  const prompt = screen.getByRole('table', { name: 'Prompt box' });
  expect(within(prompt).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Key', 'Action']);
  expect(rowText(screen.getByRole('table', { name: 'Pages' }), 'Ctrl+F')).toEqual(['Ctrl+F | Focus the search or filter box of the page']);
  expect(rowText(screen.getByRole('table', { name: 'Mouse: a Tab' }), 'Middle-click')).toEqual(['Middle-click | Close the Tab']);
  expect(screen.queryAllByRole('combobox').filter((box) => box.getAttribute('aria-label') !== 'Section')).toHaveLength(0);
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
});

const build = (number: number, change: Partial<BuildRow> = {}): BuildRow => ({ number, time: '2026-11-01T10:00:00.000Z', branch: 'master', commit: `c0ffee${number}`, uncommitted: false, state: 'good', current: false, lastGood: false, ...change });
const failed: ApplyResult = { build: 4, ok: false, running: 2, parts: ['server'], error: 'The new build did not answer in time.', log: 'The made-up server fails.', time: '2026-11-01T11:00:00.000Z' };

test('the Builds section lists each build with its branch, commit, time, and state, marks the current and the last good build, and Apply and Roll back send their requests', () => {
  const { onApply, onRollBack } = setup({}, 'builds', { builds: [build(4, { state: 'failed' }), build(3, { branch: 'claude/build-94', uncommitted: true, current: true }), build(2, { lastGood: true })], last: null, running: null });

  expect([screen.getByRole('heading', { level: 2 }).textContent, screen.getByRole('heading', { level: 3 }).textContent]).toEqual(['Updates', 'Builds']);
  const rows = within(screen.getByRole('table', { name: 'Builds' })).getAllByRole('row').slice(1);
  const cells = (row: HTMLElement): string[] => [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? '');
  const time = stamp('2026-11-01T10:00:00.000Z');
  expect(rows.map(cells)).toEqual([
    ['4', 'master', 'c0ffee4', time, 'Failed', '', 'Apply'],
    ['3', 'claude/build-94', 'c0ffee3 + changes', time, 'Good', 'Current', ''],
    ['2', 'master', 'c0ffee2', time, 'Good', 'Last good', 'Apply'],
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Apply build 4' }));
  fireEvent.click(screen.getByRole('button', { name: 'Roll back to build 2' }));
  expect(onApply.mock.calls).toEqual([[4]]);
  expect(onRollBack).toHaveBeenCalledTimes(1);
});

test('the Updates section shows the version, where updates come from, the last check and update, and Update now only when an update is ready', () => {
  const update = { available: true, running: false, checkedAt: '2026-11-09T10:00:00.000Z', last: { ok: true, text: 'Updated to build 3.', time: '2026-11-09T09:00:00.000Z' }, channel: { branch: 'release', remote: 'https://example.com/harness-app' }, newer: { commit: 'c0ffee4aaaa', date: '2026-11-09T08:00:00.000Z', count: 2 } };
  const { onUpdate, onUpdateCheck } = setup({}, 'updates', { builds: [build(3, { current: true, lastGood: true })], last: null, running: null, update });
  expect(screen.getByText('Updates come from the release branch of https://example.com/harness-app.')).toBeTruthy();
  expect(screen.getByText(`Last check: ${stamp(update.checkedAt)}.`)).toBeTruthy();
  expect(screen.getByText('Updated to build 3.')).toBeTruthy();
  expect(screen.getByText('A new version is ready', { exact: false }).textContent).toContain('c0ffee4 from');
  fireEvent.click(screen.getByRole('button', { name: 'Update now' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  expect(onUpdate).toHaveBeenCalledTimes(1);
  expect(onUpdateCheck).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter settings' }), { target: { value: 'update' } });
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Updates']);
  expect(screen.getByRole('button', { name: 'Check for updates' })).toBeTruthy();
  cleanup();

  setup({}, 'updates', { builds: [build(3, { current: true, lastGood: true })], last: null, running: null, update: { ...update, available: false, running: true, step: 'build' as const } });
  expect((screen.getByRole('button', { name: 'Updating: build…' }) as HTMLButtonElement).disabled).toBe(true);
  cleanup();

  setup({}, 'updates', { builds: [build(3, { current: true, lastGood: true })], last: null, running: null, update: { ...update, available: false, newer: null } });
  expect(screen.queryByRole('button', { name: 'Update now' })).toBeNull();
  expect(screen.getByText('You have the newest version.')).toBeTruthy();
});

test('while a request runs, the section says so and sends no other request; then it shows the result of the last apply', () => {
  setup({}, 'builds', { builds: [build(4, { state: 'failed' }), build(2, { current: true }), build(1, { lastGood: true })], last: failed, running: 4 });

  expect(screen.getByRole('status').textContent).toBe('Build 4 is being applied.');
  expect((screen.getByRole('button', { name: 'Apply build 4' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Roll back to build 1' }) as HTMLButtonElement).disabled).toBe(true);
  const result = screen.getByRole('region', { name: 'Last apply' });
  expect(within(result).getByText('Build 4 failed: The new build did not answer in time. Build 2 runs again.')).toBeTruthy();
  expect(within(result).getByText('The made-up server fails.').tagName).toBe('PRE');
});

test('a good apply shows that the new build runs, and a Roll back shows that it runs', () => {
  setup({}, 'builds', { builds: [build(3, { current: true, lastGood: true })], last: { ...failed, build: 3, ok: true, running: 3, error: null, log: '' }, running: 'roll-back' });

  expect(screen.getByRole('status').textContent).toBe('Roll back runs.');
  expect(within(screen.getByRole('region', { name: 'Last apply' })).getByText('Build 3 runs.')).toBeTruthy();
  expect(screen.queryByText(/failed/)).toBeNull();
});

test('the section of an Extension sits between the core sections and Keys, shows its component, and the filter finds it by the names of its settings', () => {
  setup({}, 'fees');
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fees');
  expect(screen.getByText('The fee section')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter settings' }), { target: { value: 'monthly' } });
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Fees']);
  expect(screen.getByText('The fee section')).toBeTruthy();
});

test('the Claude Code section shows the Account from claude auth status, the version, the New Session defaults of Claude Code, and the shell of ! commands, all read-only, and its buttons start Sign in, Sign out, and /config', () => {
  const { onDialog, onChange, onAccountRead } = setup({}, 'engine');

  const facts = within(screen.getByRole('table', { name: 'Claude Code' }));
  expect(facts.getAllByRole('row').map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent))).toEqual([
    ['Account', 'Signed in · someone@example.test · Made-up Org · maxCheck againSign in againSign out'],
    ['Claude Code version', '2.1.316'],
    ['Default model', 'opus'],
    ['Default effort', 'xhigh'],
    ['Default permission mode', 'auto'],
    ['Shell of ! commands', 'bash'],
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  fireEvent.click(screen.getByRole('button', { name: 'Claude Code /config' }));

  expect(onDialog.mock.calls).toEqual([['login'], ['logout'], ['config']]);
  expect(onAccountRead).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(onAccountRead).toHaveBeenCalledTimes(2);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryAllByRole('combobox').filter((box) => box.getAttribute('aria-label') !== 'Section')).toHaveLength(0);
});

test('the Account row says when no one is signed in, when the read still runs, and when claude auth status gave no answer', async () => {
  setup({}, 'engine', noBuilds, { ...engineFacts, account: null, model: null }, undefined, { signedIn: false, email: null, organization: null, plan: null, error: null });
  expect(screen.getByRole('row', { name: 'Account' }).textContent).toContain('Not signed in');
  expect(screen.getByRole('row', { name: /Default model/ }).textContent).toContain('Claude Code default');
  cleanup();

  setup({}, 'engine', noBuilds, engineFacts, undefined, null);
  expect(await within(screen.getByRole('row', { name: 'Account' })).findByText('Checking the account…')).toBeTruthy();
  cleanup();

  setup({}, 'engine', noBuilds, engineFacts, undefined, { signedIn: null, email: null, organization: null, plan: null, error: 'spawn claude ENOENT' });
  expect(screen.getByRole('row', { name: 'Account' }).textContent).toContain('Not known: spawn claude ENOENT');
});

test('the General section shows the Autostart state of Windows, the Rider path with its default, and the Zoom, and each control changes its store', () => {
  const { onChange, onAutostart, onPickRider } = setup({}, 'general', noBuilds, engineFacts, { autostart: 'off-in-task-manager', riderFound: null });

  expect(sections()[0]).toBe('General');
  expect(on('Autostart')).toBe(false);
  expect(screen.getByRole('group', { name: 'Autostart' }).textContent).toContain('Turned off in Task Manager');
  expect(screen.getByRole('group', { name: 'Rider path' }).textContent).toContain('No rider64.exe found');
  expect(value('Zoom')).toBe('110');

  fireEvent.click(screen.getByRole('switch', { name: 'Autostart' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick rider64.exe' }));
  choose('Zoom', '125');

  expect(onAutostart).toHaveBeenCalledWith(true);
  expect(onPickRider).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('zoom', 125);
});

test('Reset panel zooms sits next to the Zoom, and it is off while each panel is at its default zoom', () => {
  const { onChange } = setup({ panelZoom: { sidebar: 150, rail: 90 } }, 'general');

  fireEvent.click(screen.getByRole('button', { name: 'Reset panel zooms' }));
  expect(onChange).toHaveBeenCalledWith('panelZoom', undefined);
  cleanup();
  setup({}, 'general');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Reset panel zooms' }).disabled).toBe(true);
});

test('Reset list sorts brings each list back to its own order, and it is off while no list has a sort', () => {
  const { onChange } = setup({ listSorts: { 'stats.projects': { by: 'cost', direction: 'desc' } } }, 'general');

  fireEvent.click(screen.getByRole('button', { name: 'Reset list sorts' }));
  expect(onChange).toHaveBeenCalledWith('listSorts', undefined);
  cleanup();
  setup({}, 'general');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Reset list sorts' }).disabled).toBe(true);
});

test('a picked Rider path shows with its changed mark and Reset; with no pick, the found default shows', () => {
  const { onChange } = setup({ riderPath: 'D:\\Tools\\rider64.exe' }, 'general');

  expect(screen.getByRole('group', { name: 'Rider path' }).textContent).toContain('D:\\Tools\\rider64.exe');
  fireEvent.click(screen.getByRole('button', { name: 'Reset Rider path' }));
  expect(onChange).toHaveBeenCalledWith('riderPath', undefined);
  cleanup();
  setup({}, 'general');
  expect(screen.getByRole('group', { name: 'Rider path' }).textContent).toContain('JetBrains Rider 2026.2');
});

test('the Extensions section has a switch for each built-in Extension; a switch writes the off key and offers the reload, and the restart when the Extension has a server half', () => {
  const { onChange, onRestart } = setup({ extensions: { 'status-line': false } }, 'extensions');

  expect([on('Session details'), on('status-line')]).toEqual([true, false]);
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'status-line' }));
  expect(onChange).toHaveBeenLastCalledWith('extensions', undefined);
  fireEvent.click(screen.getByRole('switch', { name: 'Session details' }));
  expect(onChange).toHaveBeenLastCalledWith('extensions', { 'status-line': false, 'session-rail': false });
  expect(onRestart).not.toHaveBeenCalled();
  cleanup();

  const reload = setup({}, 'extensions');
  expect(screen.getByRole('status').textContent).toContain('Reload the window');
  fireEvent.click(screen.getByRole('button', { name: 'Reload window' }));
  expect(reload.onRestart).toHaveBeenLastCalledWith(['window']);
  cleanup();

  const restart = setup({ extensions: { 'session-rail': false } }, 'extensions');
  expect(screen.getByRole('status').textContent).toContain('short restart');
  fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
  expect(restart.onRestart).toHaveBeenLastCalledWith(['window', 'server']);
});

test('the Status line and rail section has a Reset for each changed layout and for the Module options, and the Search section rebuilds the index', () => {
  const { onChange, onRebuildIndex } = setup({ railLayout: [['session-rail.outputs']], moduleOptions: { 'status-line.words': { count: 'mine' } } }, 'status-rail');

  expect(screen.queryByRole('button', { name: 'Reset Status line layout' })).toBeNull();
  expect(screen.getByText('Right-click a Module of the status line.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reset Rail layout' }));
  expect(onChange).toHaveBeenLastCalledWith('railLayout', undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Reset Module options' }));
  expect(onChange).toHaveBeenLastCalledWith('moduleOptions', undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rebuild index' }));
  expect(onRebuildIndex).toHaveBeenCalledTimes(1);
});

test('a running apply, Roll back, or update shows the spinner in its button, the autostart entry shows a wait while it reads, and Rebuild index tells where its progress shows', async () => {
  setup({}, 'builds', { builds: [build(4, { state: 'failed' }), build(2, { current: true, lastGood: true })], last: null, running: 4 });
  const apply = screen.getByRole('button', { name: 'Apply build 4' });
  expect(apply.textContent).toBe('Applying…');
  expect(apply.querySelector('[data-testid="spinner"]')).not.toBeNull();
  expect(screen.getByRole('status').querySelector('[data-testid="spinner"]')).not.toBeNull();
  cleanup();
  setup({}, 'builds', { builds: [build(3, { current: true }), build(2, { lastGood: true })], last: null, running: 'roll-back' });
  expect(screen.getByRole('button', { name: 'Rolling back…' })).toBeTruthy();
  cleanup();
  setup({}, 'general', noBuilds, engineFacts, { autostart: undefined as never, riderFound: null });
  expect(await screen.findByText('Reading the autostart entry…')).toBeTruthy();
  expect(screen.queryByRole('switch', { name: 'Autostart' })).toBeNull();
  cleanup();
  const { onRebuildIndex } = setup({}, 'search');
  fireEvent.click(screen.getByRole('button', { name: 'Rebuild index' }));
  expect(onRebuildIndex).toHaveBeenCalled();
  expect(screen.getByText('The index rebuilds. The Search page shows its progress.')).toBeTruthy();
});

test('a slider keeps each step while the stored value has not come back yet, and sends the last one', () => {
  vi.useFakeTimers();
  try {
    const { onChange } = setup({ colorScheme: { on: true, hue: 0, colors: {} } }, 'colors');
    const slider = screen.getByRole('slider', { name: 'Hue' }) as HTMLInputElement;
    for (let step = 0; step < 5; step++) fireEvent.change(slider, { target: { value: String(Number(slider.value) + 1) } });
    expect(slider.value).toBe('5');
    act(() => void vi.advanceTimersByTime(200));
    expect(onChange).toHaveBeenLastCalledWith('colorScheme', { on: true, hue: 5, colors: {} });
  } finally {
    vi.useRealTimers();
  }
});

test('Undo brings back the value from before a Reset, and Esc in a text field leaves the field and not the page', () => {
  const onBack = vi.fn();
  function Host() {
    const [keepGoingPrompt, setPrompt] = useState('Finish the made-up work.');
    return (
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PagePart onBack={onBack}>
          <SettingsPage settings={{ ...defaults, keepGoingPrompt }} rows={keyMap} builds={noBuilds} extensionSections={[]} section="keep-going" onSection={() => {}} onChange={(_key, value) => setPrompt((value as string | undefined) ?? defaults.keepGoingPrompt)} onApply={() => {}} onRollBack={() => {}} />
        </PagePart>
      </KeyMap>
    );
  }
  render(<Host />);
  const field = screen.getByRole('textbox', { name: 'Keep-going Prompt' }) as HTMLTextAreaElement;
  fireEvent.click(screen.getByRole('button', { name: 'Reset Keep-going Prompt' }));
  expect(field.value).toBe(defaults.keepGoingPrompt);
  fireEvent.click(screen.getByRole('button', { name: 'Undo the reset of Keep-going Prompt' }));
  expect(field.value).toBe('Finish the made-up work.');

  field.focus();
  fireEvent.keyDown(field, { code: 'Escape', key: 'Escape' });
  expect([document.activeElement === field, onBack.mock.calls.length]).toEqual([false, 0]);
  fireEvent.keyDown(screen.getByTestId('page'), { code: 'Escape', key: 'Escape' });
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('the Undo of the Rail layout puts back both values that its Reset took', () => {
  const railTree = { split: 'column', children: [] } as unknown as NonNullable<PageSettings['railTree']>;
  const railLayout = [['one'], ['two']] as unknown as PageSettings['railLayout'];
  const seen: Array<[string, unknown]> = [];
  function Host() {
    const [settings, setSettings] = useState<PageSettings>({ ...defaults, railTree, railLayout });
    return (
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PagePart>
          <SettingsPage settings={settings} rows={keyMap} builds={noBuilds} extensionSections={[]} section="status-rail" onSection={() => {}} onChange={(key, value) => (seen.push([key, value]), setSettings((current) => ({ ...current, [key]: value ?? defaults[key] })))} onApply={() => {}} onRollBack={() => {}} />
        </PagePart>
      </KeyMap>
    );
  }
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: 'Reset Rail layout' }));
  fireEvent.click(screen.getByRole('button', { name: 'Undo the reset of Rail layout' }));
  expect(seen).toEqual([['railTree', undefined], ['railLayout', undefined], ['railTree', railTree], ['railLayout', railLayout]]);
  expect(screen.queryByRole('button', { name: 'Undo the reset of Rail layout' })).toBeNull();
});

test('on a phone, Back from a section that a link of another page opened goes back to that page, and else it goes to the list of sections', () => {
  vi.stubGlobal('innerWidth', 360);
  const onSection = vi.fn();
  const parts = createPhoneScreen();
  const page = (deep: boolean) => (
    <PhoneScreenPart screen={parts} deep={deep}>
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <PagePart>
          <SettingsPage settings={defaults} rows={keyMap} builds={noBuilds} extensionSections={[]} section="subagents" onSection={onSection} onChange={() => {}} onApply={() => {}} onRollBack={() => {}} />
        </PagePart>
      </KeyMap>
    </PhoneScreenPart>
  );
  const { rerender } = render(page(true));
  expect(parts.get().title).toMatchObject({ title: 'New Session', back: null });
  rerender(page(false));
  parts.get().title?.back?.current?.();
  expect(onSection).toHaveBeenCalledExactlyOnceWith(null);
});

test('on an open phone, Back from a section that you opened in the list goes to the list, also when you came to the Settings from a chat', () => {
  vi.stubGlobal('innerWidth', 360);
  const parts = createPhoneScreen();
  function Host() {
    const [section, setSection] = useState<string | null>(null);
    return (
      <PhoneScreenPart screen={parts} deep>
        <KeyMap rows={keyMap} runCommand={() => {}}>
          <PagePart>
            <SettingsPage settings={defaults} rows={keyMap} builds={noBuilds} extensionSections={[]} section={section} onSection={setSection} onChange={() => {}} onApply={() => {}} onRollBack={() => {}} />
          </PagePart>
        </KeyMap>
      </PhoneScreenPart>
    );
  }
  render(<Host />);
  expect(parts.get().title).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^New Session/ }));
  expect(parts.get().title?.title).toBe('New Session');
  act(() => parts.get().title?.back?.current?.());
  expect([parts.get().title, screen.getByRole('navigation', { name: 'Sections' }).hidden]).toEqual([null, false]);
});

test('a phone does not show a setting that has an effect only in a window of a PC, also not in the filter, and a narrow window of a PC shows it', () => {
  const screenOf = (coarse: boolean): void => {
    vi.stubGlobal('innerWidth', coarse ? 360 : 380);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query.includes('coarse'), addEventListener: () => {}, removeEventListener: () => {} }));
  };
  const find = (words: string): Array<string | null> => {
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter settings' }), { target: { value: words } });
    return rowNames();
  };
  screenOf(true);
  setup({}, 'general');
  expect(rowNames()).toEqual(['List sorts', 'Default shell']);
  cleanup();
  setup({}, null);
  expect(screen.getByRole('button', { name: /^General/ }).textContent).toContain('List sorts and the shell of a Terminal');
  expect(find('zoom')).toEqual([]);
  cleanup();
  screenOf(false);
  setup({}, 'general');
  expect(rowNames()).toEqual(['Autostart', 'Zoom', 'Panel zooms', 'List sorts', 'Default shell', 'Rider path']);
  cleanup();
  setup({}, null);
  expect(find('zoom')).toContain('Zoom');
});

test('a template or a phrase that arrives from another PC while a field has the focus is in the next change, and the own typing stays', () => {
  const onChange = vi.fn();
  const page = (section: string, settings: Partial<PageSettings>) => (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PagePart>
        <SettingsPage settings={{ ...defaults, ...settings }} rows={keyMap} builds={noBuilds} extensionSections={[]} section={section} onSection={() => {}} onChange={onChange} onApply={() => {}} onRollBack={() => {}} pairedPc />
      </PagePart>
    </KeyMap>
  );
  const mine = { name: 'mine', text: 'Fix' };
  const review = { name: 'review', text: 'Review it' };
  const { rerender } = render(page('prompt-templates', { promptTemplates: [mine] }));
  expect(screen.getByRole('img', { name: 'Same on all PCs' })).toBeTruthy();
  const text = (): HTMLElement => screen.getAllByRole('textbox', { name: 'Template text' })[0] as HTMLElement;
  act(() => text().focus());
  fireEvent.change(text(), { target: { value: 'Fix the' } });
  rerender(page('prompt-templates', { promptTemplates: [{ ...mine, text: 'Fix the' }] }));
  rerender(page('prompt-templates', { promptTemplates: [{ ...mine, text: 'Fix the' }, review] }));
  fireEvent.change(text(), { target: { value: 'Fix the build' } });
  expect(onChange).toHaveBeenLastCalledWith('promptTemplates', [{ ...mine, text: 'Fix the build' }, review]);
  rerender(page('chat', { activityPhrases: ['One'] }));
  const phrases = screen.getByRole('textbox', { name: 'Activity phrases' });
  act(() => phrases.focus());
  rerender(page('chat', { activityPhrases: ['One', 'Two'] }));
  expect((phrases as HTMLTextAreaElement).value).toBe('One\nTwo');
});
