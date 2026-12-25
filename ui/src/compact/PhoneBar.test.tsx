import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { outerBar } from './frameBar.ts';
import { PhoneBar } from './PhoneBar.tsx';
import { createPhoneScreen } from './screen.tsx';

afterEach(() => {
  cleanup();
  outerBar.set(null);
});

test('the first bar of the whole Harness of another PC has the way back and the name of the PC, because the bar around it is hidden', () => {
  render(<PhoneBar screen={createPhoneScreen()} at="list" title="Sessions" lead={<span>logo</span>} />);
  expect(screen.getByText('logo')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

  act(() => outerBar.set({ tabs: 2, lead: 'back' }));
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  expect(screen.queryByText('logo')).toBeNull();
  expect(screen.getByTestId('phone-sub').textContent).toBe('this PC');

  act(() => outerBar.set({ tabs: 2, lead: 'list' }));
  expect(screen.getByRole('button', { name: 'Hide the Session list' })).toBeTruthy();
});
