import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkSort } from './check-sort.ts';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sort-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

test('finds each sort by the language of the PC outside the list sort code module', () => {
  write({
    'protocol/src/list-sort.ts': "export const compareText = new Intl.Collator('en', {}).compare;\n",
    'server/src/list.ts': "rows.sort((a, b) => a.name.localeCompare(b.name));\nrows.sort((a, b) => a < b ? -1 : 1);\n",
    'extensions/git/ui/rows.ts': "const one = new Intl.Collator('en', { numeric: true });\nconst two = Intl.Collator(undefined);\n",
    'ui/src/list.test.tsx': "names.sort((a, b) => a.localeCompare(b, 'en'));\n",
    'node_modules/demo/index.js': 'a.localeCompare(b);\n',
  });

  const advice = 'sorts text by the language of the PC: use compareText, compareTextLoose, compareTextNumeric, or compareTextNatural of protocol/src/list-sort.ts (an Extension gets them from extension-api)';
  expect(checkSort(root)).toEqual([`extensions/git/ui/rows.ts:1 ${advice}`, `extensions/git/ui/rows.ts:2 ${advice}`, `server/src/list.ts:1 ${advice}`, `ui/src/list.test.tsx:1 ${advice}`]);
});
