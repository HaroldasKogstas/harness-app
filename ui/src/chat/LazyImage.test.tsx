import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { LazyImage } from './LazyImage.tsx';

afterEach(cleanup);

test('an image loads only when it comes near the screen', () => {
  render(<LazyImage src="/images/a.png" alt="A made-up image" />);

  expect(screen.getByRole('img', { name: 'A made-up image' }).getAttribute('loading')).toBe('lazy');
});
