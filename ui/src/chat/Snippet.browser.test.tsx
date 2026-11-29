import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import '../index.css';
import { Markdown } from './Markdown.tsx';
import { SnippetContext } from './Snippet.tsx';

afterEach(cleanup);

test('the line numbers of a snippet that does not wrap stay at the left edge when the snippet scrolls to the right', () => {
  const text = `\`\`\`\nshort\n${'x'.repeat(400)}\n\`\`\``;
  const { container, rerender } = render(
    <div className="markdown" style={{ width: 300 }}>
      <SnippetContext value={{ wrap: false, numbers: true, set: () => {} }}>
        <Markdown text={text} />
      </SnippetContext>
    </div>,
  );
  const pre = container.querySelector('pre') as HTMLElement;
  const lines = [...container.querySelectorAll<HTMLElement>('.code-line')];
  expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
  expect(lines.map((line) => [getComputedStyle(line, '::before').position, line.getBoundingClientRect().width >= pre.scrollWidth - 30])).toEqual([
    ['sticky', true],
    ['sticky', true],
  ]);

  rerender(
    <div className="markdown" style={{ width: 300 }}>
      <SnippetContext value={{ wrap: true, numbers: true, set: () => {} }}>
        <Markdown text={text} />
      </SnippetContext>
    </div>,
  );
  expect(getComputedStyle(container.querySelector('.code-line') as HTMLElement, '::before').position).toBe('absolute');
});
