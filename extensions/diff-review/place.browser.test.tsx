import { cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, test } from 'vitest';
import { useSteadyPlace } from './place.ts';

afterEach(cleanup);

type Files = Record<string, readonly string[]>;

function List({ files }: { files: Files }) {
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useSteadyPlace(scroll, content, true);
  return (
    <div ref={scroll} data-testid="scroll" style={{ height: 200, overflowY: 'auto', overflowAnchor: 'none' }}>
      <div ref={content}>
        {Object.entries(files).map(([name, lines]) => (
          <section key={name} data-file={name}>
            <div style={{ height: 30 }}>{name}</div>
            <div style={{ overflowX: 'auto' }}>
              {lines.map((line) => (
                <div key={line} data-kind="context" style={{ height: 20 }}>
                  {line}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const lines = (name: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${name} ${index}`);
const frames = async (count = 3): Promise<void> => {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

test('the line that you read stays in its place when a file above it or its own file gets more lines, and a list at its top stays at its top', async () => {
  const files = { 'a.ts': lines('a', 20), 'b.ts': lines('b', 40), 'c.ts': lines('c', 40) };
  const view = render(<List files={files} />);
  const box = view.getByTestId('scroll');
  const topOf = (text: string): number => Math.round(view.getByText(text).getBoundingClientRect().top - box.getBoundingClientRect().top);

  view.rerender(<List files={{ ...files, 'a.ts': [...lines('new', 5), ...files['a.ts']] }} />);
  await frames();
  expect(box.scrollTop).toBe(0);
  view.rerender(<List files={files} />);
  await frames();

  box.scrollTop = 30 + 20 * 20 + 30 + 10 * 20 + 7;
  await frames();
  expect(topOf('b 12')).toBe(33);
  view.rerender(<List files={{ ...files, 'a.ts': [...lines('new', 5), ...files['a.ts']] }} />);
  await frames();
  expect(topOf('b 12')).toBe(33);
  view.rerender(<List files={{ ...files, 'b.ts': ['b 0', ...lines('live', 8), ...files['b.ts'].slice(1)] }} />);
  await frames();
  expect(topOf('b 12')).toBe(33);
  view.rerender(<List files={files} />);
  await frames();
  expect(topOf('b 12')).toBe(33);

  box.scrollTop = 30 + 20 * 20 - 10;
  await frames();
  view.rerender(<List files={{ ...files, 'b.ts': lines('b', 44) }} />);
  await frames();
  expect(topOf('b.ts')).toBe(10);
});
