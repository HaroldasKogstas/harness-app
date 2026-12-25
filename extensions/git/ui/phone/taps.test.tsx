import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { oneTap, twiceMs } from './taps.ts';

afterEach(cleanup);

let clock = 10_000;

function Files() {
  const [files, setFiles] = useState(['one.ts', 'two.ts', 'three.ts']);
  const [step, setStep] = useState(0);
  return (
    <div onClickCapture={oneTap}>
      <button type="button" onClick={() => setFiles(files.slice(1))}>
        Stage {files[0]}
      </button>
      <button type="button" data-repeat onClick={() => setStep(step + 1)}>
        Step {step}
      </button>
      <label>
        <input type="checkbox" />
        Force
      </label>
    </div>
  );
}

function tap(element: Element, at: { x: number; y: number }, passed: number): void {
  clock += passed;
  const event = createEvent.click(element, { detail: 1, clientX: at.x, clientY: at.y });
  Object.defineProperty(event, 'timeStamp', { value: clock });
  fireEvent(element, event);
}

const button = (name: RegExp): HTMLElement => screen.getByRole('button', { name });

test('the second of two fast taps does not stage the file that comes under the finger, and a tap after it does', () => {
  render(<Files />);
  tap(button(/^Stage/), { x: 330, y: 160 }, 5000);
  tap(button(/^Stage/), { x: 333, y: 158 }, 120);
  expect(button(/^Stage/).textContent).toBe('Stage two.ts');
  tap(button(/^Stage/), { x: 333, y: 158 }, twiceMs + 1);
  expect(button(/^Stage/).textContent).toBe('Stage three.ts');
});

test('two fast taps at two places are two taps, and a step button takes each tap', () => {
  render(<Files />);
  tap(button(/^Step/), { x: 200, y: 20 }, 5000);
  tap(button(/^Step/), { x: 200, y: 20 }, 120);
  expect(button(/^Step/).textContent).toBe('Step 2');
  tap(button(/^Stage/), { x: 330, y: 160 }, 120);
  expect(button(/^Stage/).textContent).toBe('Stage two.ts');
});

test('a tap on the words of a checkbox still sets it', () => {
  render(<Files />);
  tap(screen.getByText('Force'), { x: 20, y: 300 }, 5000);
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
});
