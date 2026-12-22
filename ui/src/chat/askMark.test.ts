import { afterEach, expect, test } from 'vitest';
import { askRanges } from './askMark.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const chat = (html: string): HTMLElement => {
  document.body.innerHTML = `<div id="root"><div data-find="reply-turn-1">${html}</div><div data-find="n1">Another text. Limit 20?</div></div>`;
  return document.getElementById('root') as HTMLElement;
};

test('the mark of an open question covers its line in the drawn text, also through bold text, code, and a list, and the whole message when the line is not there', () => {
  const root = chat('<p>It is ready.</p><ol><li><strong>Limit</strong> 20?</li><li>Should I run <code>npm test</code> now?</li></ol><p>I go on.</p>');
  const marked = (lines: string[], target = 'reply:turn-1'): string[] => askRanges(root, { target, lines }).map((range) => range.toString());
  expect(marked(['Limit 20?', 'Should I run npm test now?'])).toEqual(['Limit 20?', 'Should I run npm test now?']);
  expect(marked(['Limit 20?'], 'item:n1')).toEqual(['Limit 20?']);
  expect(marked(['Something else?']).join('')).toBe('It is ready.Limit 20?Should I run npm test now?I go on.');
  expect(marked(['Limit 20?'], 'item:gone')).toEqual([]);
});
