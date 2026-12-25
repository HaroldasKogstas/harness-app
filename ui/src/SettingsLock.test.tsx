import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { defaultSettings, pageSettings } from '@harness/protocol/settings';
import { KeyMap, PagePart } from './keys.tsx';
import { SettingsPage } from './SettingsPage.tsx';

vi.mock('./bridge.ts', async (load) => ({ ...(await load<typeof import('./bridge.ts')>()), remote: { view: 'window' } }));

afterEach(cleanup);

const show = (section: string, builtIn: Array<{ name: string; server: boolean; loaded: boolean }> = []) =>
  render(
    <KeyMap rows={[...keyMap]} runCommand={() => {}}>
      <PagePart>
        <SettingsPage settings={pageSettings(defaultSettings)} rows={[...keyMap]} builds={{ builds: [], last: null, running: null }} extensionSections={[]} section={section} onSection={() => {}} onChange={() => {}} onApply={() => {}} onRollBack={() => {}} builtIn={builtIn} />
      </PagePart>
    </KeyMap>,
  );

test('a phone shows a setting that only the PC itself can change, but with no control that does nothing', () => {
  show('chat');
  const locked = screen.getByRole('group', { name: 'Tell Claude how to name a file' });
  expect(within(locked).getByRole<HTMLInputElement>('switch').closest('fieldset')?.disabled).toBe(true);
  expect(locked.textContent).toContain('You can change this only on the PC itself.');
  const free = screen.getByRole('group', { name: 'Spell check' });
  expect(within(free).getByRole('switch').closest('fieldset')).toBeNull();
  expect(free.textContent).not.toContain('only on');
});

test('a phone offers no sign-in and no restart, because the PC refuses both, and it can load its own page again', () => {
  show('engine');
  expect(screen.queryByRole('button', { name: /Sign/ })).toBeNull();
  expect(screen.getByRole('row', { name: 'Account' }).textContent).toContain('You can sign in and out only on the PC itself.');
  cleanup();

  show('extensions', [{ name: 'storage', server: true, loaded: false }]);
  expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('only in the Harness window on the PC');
  cleanup();

  show('extensions', [{ name: 'tool-cards', server: false, loaded: false }]);
  expect(screen.getByRole('button', { name: 'Reload window' })).toBeTruthy();
});
