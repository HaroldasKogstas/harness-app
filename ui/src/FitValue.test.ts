import { expect, test } from 'vitest';
import { fitForm, formTemplate } from './FitValue.tsx';

test('a value takes its longest form that fits the room, its shortest form when none fits, and its digits never change the choice', () => {
  expect(fitForm([120, 70, 30], 200)).toBe(0);
  expect(fitForm([120, 70, 30], 90)).toBe(1);
  expect(fitForm([120, 70, 30], 50)).toBe(2);
  expect(fitForm([120, 70, 30], 10)).toBe(2);
  expect(fitForm([], 10)).toBe(0);
  expect(formTemplate(' 12% · 3.4 GB')).toBe(formTemplate(' 98% · 9.9 GB'));
});
