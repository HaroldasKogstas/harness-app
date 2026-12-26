import { useSyncExternalStore, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { GitUi } from '../Page.tsx';
import { CloneDialog, InitDialog } from './setup.tsx';

afterEach(cleanup);

const Plain = ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>;
const refusal = 'desk-pc shares only the files of its Projects.';
const Dialog = ({ children, footer }: { children?: ReactNode; footer?: ReactNode }) => (
  <div>
    {children}
    {footer}
  </div>
);

const apiOn = (phone: boolean): GitUi =>
  ({
    name: 'git',
    call: vi.fn(async () => ({ off: 'No GitHub here', rows: [] })),
    useData: (name: string, repo?: string | null) => {
      if (name === 'repo' && repo != null) throw new Error(refusal);
    },
    usePhone: () => useSyncExternalStore(() => () => {}, () => phone),
    opensPaths: () => false,
    Dialog,
    Wait: () => null,
    BusyButton: Plain,
  }) as unknown as GitUi;

test.each([
  [false, 'It opens as a Repo tab when the clone ends.'],
  [true, 'It opens when the clone ends.'],
])('the Clone dialog stays while you type the URL and a folder that the PC does not share (phone: %s)', async (phone, end) => {
  render(<CloneDialog api={apiOn(phone)} onClose={() => {}} onOpened={() => {}} />);
  await screen.findByTestId('github-off');

  fireEvent.change(screen.getByRole('textbox', { name: 'URL' }), { target: { value: 'https://example.com/work/lamp.git' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Parent folder' }), { target: { value: 'C:\\work' } });

  expect(screen.getByText(`The repository goes to C:\\work\\lamp. ${end}`)).toBeTruthy();
});

test('the Initialize dialog stays while you type a folder that the PC does not share, and its refusal comes into view', async () => {
  const shown: string[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this.textContent);
    return Promise.resolve() as unknown as void;
  };
  const api = apiOn(true);
  const { unmount } = render(<InitDialog api={api} folder={null} onClose={() => {}} onOpened={() => {}} />);
  const folder = screen.getByRole<HTMLInputElement>('textbox', { name: 'Folder' });
  fireEvent.change(folder, { target: { value: 'C:\\wo' } });
  expect(folder.value).toBe('C:\\wo');

  vi.mocked(api.call).mockRejectedValue(new Error(refusal));
  fireEvent.click(screen.getByRole('button', { name: 'Initialize' }));

  await screen.findByText(refusal);
  await waitFor(() => expect(shown).toEqual([refusal]));
  expect(unmount).not.toThrow();
});
