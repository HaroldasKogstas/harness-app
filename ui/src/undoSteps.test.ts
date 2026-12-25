import { expect, test } from 'vitest';
import { startsStep } from './undoSteps.ts';

type Edit = (text: string) => string;

const typed = (text: string): Edit[] => [...text].map((letter) => (now) => now + letter);
const deleted = (count: number): Edit[] => Array.from({ length: count }, () => (now) => now.slice(0, -1));

function stepsOf(edits: readonly Edit[]): string[] {
  const steps = [''];
  for (const edit of edits) {
    const last = steps.at(-1) ?? '';
    const next = edit(last);
    if (steps.length > 1 && !startsStep(steps.at(-2) ?? '', last, next, next.length)) steps[steps.length - 1] = next;
    else steps.push(next);
  }
  return steps;
}

test('one undo takes back some words of a text that you type with no pause, never a part of a word, and never two lines', () => {
  const steps = stepsOf(typed('Look at the clock of the start screen, it shows the wrong hour.\nAlso move it.'));

  expect(steps).toEqual([
    '',
    'Look at the clock of the start ',
    'Look at the clock of the start screen, it shows the wrong hour.',
    'Look at the clock of the start screen, it shows the wrong hour.\nAlso move it.',
  ]);
});

test('a run of deletes and the words that you type after it are two steps', () => {
  expect(stepsOf([...typed('Move it up'), ...deleted(2), ...typed('down')])).toEqual(['', 'Move it up', 'Move it ', 'Move it down']);
});

test('letters in the middle of the text count at the caret', () => {
  expect(startsStep('Move it.', 'Move the small clock of the start screen it.', 'Move the small clock of the start screen nit.', 42)).toBe(true);
  expect(startsStep('Move it.', 'Move the small clock of the start screen it.', 'Move the small clock of the start screens it.', 41)).toBe(false);
});
