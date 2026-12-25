import fs from 'node:fs';
import path from 'node:path';

const theme = 'ui/src/index.css';
const keyHintFile = 'ui/src/keys.tsx';
const keyHint = /<kbd\b|\bkey-hint\b/;
const controlsFile = 'ui/src/controls.tsx';
const fontSize = /\btext-\[[0-9.]+(?:px|r?em)\]|\bfont(?:-size)?:\s*(?:[a-z0-9]+\s+)*[0-9.]+px/;
const nativeControl = /<select\b|\btype=\{?["'`](?:radio|checkbox|range|date|datetime-local|month|week|time)["'`]/;

const colorValue =
  /(?<=['"`[\s:(,])#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(|-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/i;

function restylesAll(line: string): boolean {
  if (!line.includes(':has(') || !/[{,]\s*$/.test(line)) return false;
  let flat = line;
  while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, (inner) => (inner.includes(':has') ? ':has' : ''));
  return flat.split(/[,{]/).some((selector) => {
    const [, before = '', last = ''] = /^(.*[^\s>~+])(?:\s*>\s*|\s+)([^\s>~+]+)\s*$/.exec(selector) ?? [];
    return before.includes(':has') && /^\*?(?:::?(?!is\b|where\b)[\w-]+)*$/.test(last);
  });
}

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sourceFiles(full);
    return /\.(ts|tsx|mts|css)$/.test(entry.name) && !entry.name.includes('.test.') ? [full] : [];
  });
}

export function checkStyle(root: string): string[] {
  const files = ['ui/src', 'extensions'].flatMap((dir) => sourceFiles(path.join(root, dir)));
  const broken: string[] = [];
  for (const file of files.sort()) {
    const name = path.relative(root, file).split(path.sep).join('/');
    let text = fs.readFileSync(file, 'utf8');
    if (name === theme) text = text.replace(/^:root\s*\{[^}]*\}/m, (block) => block.replace(/[^\n]/g, ''));
    text.split('\n').forEach((line, index) => {
      if (colorValue.test(line)) broken.push(`${name}:${index + 1} has a color value: use a variable of ${theme}`);
      if (name !== theme && name !== keyHintFile && keyHint.test(line)) {
        broken.push(`${name}:${index + 1} has a key hint: use KeyHint of ${keyHintFile}, which shows a key of the key map`);
      }
      if (fontSize.test(line)) broken.push(`${name}:${index + 1} has a font size of its own: use a step of the type scale of ${theme}, such as text-sm or var(--t-sm)`);
      if (name.endsWith('.css') && restylesAll(line)) broken.push(`${name}:${index + 1} has :has() before a last part with no class, tag, or attribute: each insert of a node then restyles the whole page`);
      if (name !== controlsFile && !name.endsWith('.css') && nativeControl.test(line)) {
        broken.push(`${name}:${index + 1} has a native form control: use Select, Checkbox, Radio, Switch, Range, or DateField of ${controlsFile}`);
      }
    });
  }
  return broken;
}

if (import.meta.main) {
  const broken = checkStyle(path.join(import.meta.dirname, '..'));
  for (const line of broken) process.stderr.write(`${line}\n`);
  process.exit(broken.length > 0 ? 1 : 0);
}
