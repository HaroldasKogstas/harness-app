import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { crashLoop } from '@harness/protocol/crash-loop';
import { rescuePage } from './rescue.ts';

test('the rescue page shows the error and the log as text, not as markup', () => {
  const page = rescuePage('<h1>{{error}}</h1><pre>{{log}}</pre>', 'server', 'The <b>server</b> crashed.', 'line 1\nline <2>', null);
  expect(page).toBe('<h1>The &lt;b&gt;server&lt;/b&gt; crashed.</h1><pre>line 1\nline &lt;2&gt;</pre>');
});

test('the rescue page shows a dollar sign of the error and the log as it is', () => {
  const page = rescuePage('<h1>{{error}}</h1><pre>{{log}}</pre>', 'ui', "Cost $$ and $' here.", "s.replace(/x/g, '$&')", null);
  expect(page).toBe("<h1>Cost $$ and $' here.</h1><pre>s.replace(/x/g, '$&amp;')</pre>");
});

test('the rescue page names the failed part and the build of Roll back, and has no Roll back when no older good build is there', () => {
  const template = fs.readFileSync(path.join(import.meta.dirname, 'rescue.html'), 'utf8');
  const older = rescuePage(template, 'host', 'It ended.', '', 5);
  expect(older).toContain('<h1>The Session host failed</h1>');
  expect(older).toContain('Roll back to build 5</a>');
  const none = rescuePage(template, 'server', 'It ended.', '', null);
  expect(none).toContain('id="retry"');
  expect(none).not.toMatch(/roll.back/i);
  expect(older + none).not.toContain('{{');
});

test('the third crash of a part in 5 minutes is a crash loop, and older crashes do not count', () => {
  const loop = crashLoop();
  expect([loop.crash(0), loop.crash(60_000), loop.crash(6 * 60_000), loop.crash(6 * 60_000 + 1), loop.crash(6 * 60_000 + 2)]).toEqual([false, false, false, false, true]);
  loop.reset();
  expect(loop.crash(7 * 60_000)).toBe(false);
});
