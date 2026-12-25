import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkStyle } from './check-style.ts';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-style-'));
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

test('passes colors that come only from the :root block of the theme', () => {
  write({
    'ui/src/index.css': ':root {\n  --glass: #151515;\n  --field: rgba(0, 0, 0, .28);\n}\n\n.pane {\n  background: var(--glass);\n}\n',
    'ui/src/Pane.tsx': 'export const Pane = () => <div className="bg-glass text-muted" title="owner/repo#123" />;\n',
    'ui/src/Pane.browser.test.tsx': "expect(color).toBe('rgb(21, 21, 21)');\n",
    'extensions/search/ui.tsx': 'export const Hit = () => <span className="text-acc" />;\n',
  });

  expect(checkStyle(root)).toEqual([]);
});

test('finds each color value outside the :root block of the theme', () => {
  write({
    'ui/src/index.css': ':root {\n  --glass: #151515;\n}\n\n.pane {\n  border-color: #2c2c2c;\n}\n',
    'ui/src/Pane.tsx': "const a = <div className=\"bg-[#123456]\" />;\nconst b = <div style={{ color: 'rgba(0, 0, 0, .5)' }} />;\nconst c = <p className=\"text-red border-neutral-700\" />;\n",
    'extensions/search/ui.css': '.hit {\n  color: hsl(10 50% 50%);\n}\n',
  });

  expect(checkStyle(root)).toEqual([
    'extensions/search/ui.css:2 has a color value: use a variable of ui/src/index.css',
    'ui/src/Pane.tsx:1 has a color value: use a variable of ui/src/index.css',
    'ui/src/Pane.tsx:2 has a color value: use a variable of ui/src/index.css',
    'ui/src/Pane.tsx:3 has a color value: use a variable of ui/src/index.css',
    'ui/src/index.css:6 has a color value: use a variable of ui/src/index.css',
  ]);
});

test('finds a key hint outside the KeyHint of the key map', () => {
  write({
    'ui/src/index.css': '.key-hint {\n  padding: 3px 5px;\n}\n',
    'ui/src/keys.tsx': 'export const KeyHint = () => <kbd className="key-hint">Ctrl+T</kbd>;\n',
    'ui/src/Sidebar.tsx': 'const a = <span className="key-hint">Ctrl+T</span>;\nconst b = <kbd>Esc</kbd>;\n',
    'extensions/search/ui.tsx': 'export const Hint = () => <kbd className="chip">Enter</kbd>;\n',
  });

  expect(checkStyle(root)).toEqual([
    'extensions/search/ui.tsx:1 has a key hint: use KeyHint of ui/src/keys.tsx, which shows a key of the key map',
    'ui/src/Sidebar.tsx:1 has a key hint: use KeyHint of ui/src/keys.tsx, which shows a key of the key map',
    'ui/src/Sidebar.tsx:2 has a key hint: use KeyHint of ui/src/keys.tsx, which shows a key of the key map',
  ]);
});

test('finds a native select, radio, checkbox, range, or date input outside the shared controls', () => {
  write({
    'ui/src/controls.tsx': 'export const Checkbox = () => <input type="checkbox" />;\nexport const Range = () => <input type="range" />;\n',
    'ui/src/Form.tsx': "const a = <select aria-label=\"Zoom\" />;\nconst b = <input type=\"radio\" />;\nconst c = <input type={'date'} />;\nconst d = <input type=\"text\" />;\n",
    'ui/src/Form.test.tsx': 'render(<input type="checkbox" />);\n',
    'extensions/inbox/ui.tsx': 'const e = <input\n  type="range"\n/>;\nconst f = <input type="checkbox" role="switch" />;\n',
  });

  const advice = 'has a native form control: use Select, Checkbox, Radio, Switch, Range, or DateField of ui/src/controls.tsx';
  expect(checkStyle(root)).toEqual([`extensions/inbox/ui.tsx:2 ${advice}`, `extensions/inbox/ui.tsx:4 ${advice}`, `ui/src/Form.tsx:1 ${advice}`, `ui/src/Form.tsx:2 ${advice}`, `ui/src/Form.tsx:3 ${advice}`]);
});

test('finds a font size that is not a step of the type scale', () => {
  write({
    'ui/src/index.css': ':root {\n  --t-sm: 12px;\n}\n\n.a {\n  font: 500 var(--t-sm)/20px var(--font-mono);\n}\n\n.b {\n  font: 600 9.5px/12px var(--font-mono);\n}\n\n.c {\n  font-size: 13.5px;\n}\n',
    'ui/src/Pane.tsx': 'const a = <p className="text-sm leading-[1.4]" />;\nconst b = <p className="text-[12.5px]" />;\n',
  });

  expect(checkStyle(root)).toEqual([
    'ui/src/Pane.tsx:2 has a font size of its own: use a step of the type scale of ui/src/index.css, such as text-sm or var(--t-sm)',
    'ui/src/index.css:10 has a font size of its own: use a step of the type scale of ui/src/index.css, such as text-sm or var(--t-sm)',
    'ui/src/index.css:14 has a font size of its own: use a step of the type scale of ui/src/index.css, such as text-sm or var(--t-sm)',
  ]);
});

test('finds a rule with :has() whose last part names no class, tag, or attribute, because it restyles the whole page at each insert', () => {
  write({
    'ui/src/index.css': ".marks > :not(.kept, :has(> .icon)) > * {\n}\n\n.marks:has(.icon) * {\n}\n\n.box > :has(> .line) ~ * {\n}\n\n.frame:has(> * > .chip) .list {\n}\n\n.pane:has([data-none]) > :has(> .edge) {\n}\n\n.tab:is(:hover, :has(:focus)):has(> .warm) > .marks > :last-child,\n.tab:has(.warm) > .marks {\n}\n",
  });

  expect(checkStyle(root).map((line) => line.split(' ')[0])).toEqual(['ui/src/index.css:1', 'ui/src/index.css:4', 'ui/src/index.css:13', 'ui/src/index.css:16']);
});
