import { expect, test } from 'vitest';
import { crashLoop } from '@harness/protocol/crash-loop';
import { rescuePage } from './rescue.ts';

test('the rescue page shows the error and the log as text, not as markup', () => {
  const page = rescuePage('<h1>{{error}}</h1><pre>{{log}}</pre>', 'The <b>server</b> crashed.', 'line 1\nline <2>');
  expect(page).toBe('<h1>The &lt;b&gt;server&lt;/b&gt; crashed.</h1><pre>line 1\nline &lt;2&gt;</pre>');
});

test('the rescue page shows a dollar sign of the error and the log as it is', () => {
  const page = rescuePage('<h1>{{error}}</h1><pre>{{log}}</pre>', "Cost $$ and $' here.", "s.replace(/x/g, '$&')");
  expect(page).toBe("<h1>Cost $$ and $' here.</h1><pre>s.replace(/x/g, '$&amp;')</pre>");
});

test('the third crash of a part in 5 minutes is a crash loop, and older crashes do not count', () => {
  const loop = crashLoop();
  expect([loop.crash(0), loop.crash(60_000), loop.crash(6 * 60_000), loop.crash(6 * 60_000 + 1), loop.crash(6 * 60_000 + 2)]).toEqual([false, false, false, false, true]);
  loop.reset();
  expect(loop.crash(7 * 60_000)).toBe(false);
});
